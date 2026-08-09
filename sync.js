'use strict';

// Sincronização opcional entre aparelhos (Firebase Authentication + Cloud Firestore).
// Regra central: o Firestore NUNCA recebe texto simples. Tudo é cifrado neste
// aparelho, antes do envio, com a "chave de sincronização" — um segredo separado
// da senha da conta (necessário porque o login por Google não expõe uma senha
// para o app usar como material de chave). Login = quem você é; chave de
// sincronização = o que protege os dados, e nunca é enviada ao Firebase.
//
// Reaproveita o mesmo desenho já usado para o PIN local (script.js/storage.js):
// PBKDF2 -> HKDF (domínios separados) -> chave AES-256-GCM, mantida só em
// memória. O envelope de cada documento é o mesmo formato do storage.js local:
// {<campoId>, cifrado:true, iv, dados}.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, connectAuthEmulator, onAuthStateChanged,
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  GoogleAuthProvider, signInWithPopup, signOut as signOutFirebase
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore, connectFirestoreEmulator,
  doc, getDoc, setDoc, collection, getDocs, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

window.PortoSeguroSync = (() => {
  // Configuração real do app Web "Porto Seguro Web", registrado no projeto
  // Firebase porto-seguro-ananunes (Console do Firebase → Configurações do
  // projeto → Seus apps → Web). A apiKey aqui não é um segredo: ela só
  // identifica o projeto, quem autoriza o acesso são as regras do Firestore.
  const CONFIGURACAO_FIREBASE = {
    apiKey: 'AIzaSyBdxwIf9JnwtuKK0lRNTtsKVHVUMkyfmOw',
    authDomain: 'porto-seguro-ananunes.firebaseapp.com',
    projectId: 'porto-seguro-ananunes',
    storageBucket: 'porto-seguro-ananunes.firebasestorage.app',
    messagingSenderId: '1066253106604',
    appId: '1:1066253106604:web:1acac60dde788bee660e09'
  };

  const ITERACOES_SINCRONIZACAO = 600000;
  const CHAVE_ESTADO_SYNC = 'portoSeguro.syncEstado.v1'; // bookkeeping local; não é segredo
  const CHAVE_CONTA_DADOS_LOCAL = 'portoSeguro.syncContaDados.v1';
  const PREFIXO_BLOQUEIO_SYNC = 'portoSeguro.sync.v1.';
  const CAMPO_OPERACAO_SYNC = '__portoSeguroSyncOperationId';

  function novoIdentificadorCausal() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hexadecimal = [...bytes].map(valor => valor.toString(16).padStart(2, '0')).join('');
    return `${hexadecimal.slice(0, 8)}-${hexadecimal.slice(8, 12)}-${hexadecimal.slice(12, 16)}-${hexadecimal.slice(16, 20)}-${hexadecimal.slice(20)}`;
  }

  // Cada entrada descreve como ler/gravar/excluir localmente, para o motor de
  // sincronização genérico poder tratar todas as coleções da mesma forma.
  function definirColecoes(armazenamento) {
    return {
      registros: {
        buscarTodosLocal: () => armazenamento.buscarTodos(),
        salvarLocal: item => armazenamento.salvar(item),
        excluirLocal: id => armazenamento.excluir(id)
      },
      feedbackApoio: {
        buscarTodosLocal: () => armazenamento.buscarFeedbackApoio(),
        salvarLocal: item => armazenamento.salvarFeedbackApoio(item),
        excluirLocal: null // não existe exclusão de feedback na interface hoje
      },
      relatoriosSalvos: {
        buscarTodosLocal: () => armazenamento.buscarRelatorios(),
        salvarLocal: item => armazenamento.salvarRelatorio(item),
        excluirLocal: null // não existe exclusão de relatório salvo na interface hoje
      },
      planoSeguranca: {
        buscarTodosLocal: async () => { const p = await armazenamento.buscarPlanoSeguranca(); return p ? [p] : []; },
        salvarLocal: item => armazenamento.salvarPlanoSeguranca(item),
        excluirLocal: () => armazenamento.excluirPlanoSeguranca()
      },
      perfilAcolhimento: {
        buscarTodosLocal: async () => { const p = await armazenamento.buscarPerfilAcolhimento(); return p ? [p] : []; },
        salvarLocal: item => armazenamento.salvarPerfilAcolhimento(item),
        excluirLocal: () => armazenamento.excluirPerfilAcolhimento()
      },
      // Só os campos de texto da caixa de acolhimento sincronizam nesta versão.
      // Foto e áudio ficam somente neste aparelho (mesmo limite já existe hoje
      // no backup JSON local) — nunca tocamos nesses campos aqui.
      caixaAcolhimento: {
        buscarTodosLocal: async () => {
          const c = await armazenamento.buscarCaixaAcolhimento();
          if (!c) return [];
          const { photo, audio, ...texto } = c;
          return ['mensagem','funciona','lembranca','exercicio'].some(campo => texto[campo]) ? [texto] : [];
        },
        salvarLocal: async item => {
          const atual = (await armazenamento.buscarCaixaAcolhimento()) || { id: 'minha-caixa' };
          await armazenamento.salvarCaixaAcolhimento({ ...atual, ...item });
        },
        excluirLocal: async () => {
          const atual = await armazenamento.buscarCaixaAcolhimento();
          if (!atual) return;
          // O tombstone remove somente o conteúdo sincronizado; mídia continua
          // estritamente local e volta a receber texto se houver recriação remota.
          await armazenamento.salvarCaixaAcolhimento({ ...atual, mensagem: '', funciona: '', lembranca: '', exercicio: '', updatedAt: new Date().toISOString() });
        }
      }
    };
  }

  let app = null, auth = null, db = null, armazenamento = null;
  let chaveSincronizacao = null; // CryptoKey AES-GCM em memória; nunca persistida
  let uidChaveSincronizacao = null;
  let operacaoSincronizacaoEmAndamento = false;
  let ultimaSincronizacao = null;
  let ultimoErro = null;
  let geracaoSincronizacao = 0;
  let ultimoMotivoPausa = 'pausada';

  function inicializar(storage) {
    armazenamento = storage;
    if (app) return;
    app = initializeApp(CONFIGURACAO_FIREBASE);
    auth = getAuth(app);
    db = getFirestore(app);
    onAuthStateChanged(auth, usuario => {
      if (uidChaveSincronizacao && uidChaveSincronizacao !== (usuario?.uid || null)) limparChaveSincronizacao();
    });
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      try { connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true }); } catch {}
      try { connectFirestoreEmulator(db, 'localhost', 8085); } catch {}
    }
  }

  // --- Derivação da chave de sincronização (mesmo padrão do PIN local) -----
  function bytesBase64(bytes) { return btoa(String.fromCharCode(...bytes)); }
  function base64Bytes(b64) { return Uint8Array.from(atob(b64), c => c.charCodeAt(0)); }

  async function derivarBitsBrutos(frase, salBase64, iteracoes) {
    const sal = base64Bytes(salBase64);
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(frase), 'PBKDF2', false, ['deriveBits']);
    return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: sal, iterations: iteracoes, hash: 'SHA-256' }, material, 256);
  }
  async function derivarHashVerificacao(frase, salBase64, iteracoes) {
    const bits = await derivarBitsBrutos(frase, salBase64, iteracoes);
    const hkdf = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveBits']);
    const saida = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('portoSeguro.sync-verificacao.v1') }, hkdf, 256);
    return bytesBase64(new Uint8Array(saida));
  }
  async function derivarChave(frase, salBase64, iteracoes) {
    const bits = await derivarBitsBrutos(frase, salBase64, iteracoes);
    const hkdf = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('portoSeguro.sync-cifragem.v1') }, hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  function pausarSincronizacao(motivo = 'pausada') { ultimoMotivoPausa = motivo; geracaoSincronizacao++; }
  function erroSessaoAlterada() {
    const erro = new Error('A conta mudou durante a operação. A chave não foi mantida neste aparelho.');
    erro.name = 'SyncSessionChangedError';
    return erro;
  }
  function exigirUsuario(uid) { if (!uid || usuarioAtual()?.uid !== uid) throw erroSessaoAlterada(); }
  function definirChaveSincronizacao(chave, uidEsperado = null) {
    const nova = chave || null;
    const novoUid = nova ? (uidEsperado || usuarioAtual()?.uid || null) : null;
    if (nova) exigirUsuario(novoUid);
    if (nova !== chaveSincronizacao || novoUid !== uidChaveSincronizacao) pausarSincronizacao('chave-alterada');
    chaveSincronizacao = nova;
    uidChaveSincronizacao = novoUid;
  }
  function limparChaveSincronizacao() { definirChaveSincronizacao(null); }
  function temChaveSincronizacao() { return chaveSincronizacao !== null && uidChaveSincronizacao === usuarioAtual()?.uid; }

  function erroSincronizacaoPausada(motivo) {
    const erro = new Error(`Sincronização pausada: ${motivo}.`);
    erro.name = 'SyncPausedError';
    erro.motivo = motivo;
    return erro;
  }

  function verificarSincronizacaoAtiva(contexto) {
    let motivo = null;
    if (contexto.geracao !== geracaoSincronizacao) motivo = ultimoMotivoPausa;
    else if (usuarioAtual()?.uid !== contexto.uid || chaveSincronizacao !== contexto.chave || uidChaveSincronizacao !== contexto.uid) motivo = 'sessao-alterada';
    else {
      const informacoes = armazenamento?.informacoes?.();
      if (informacoes?.modo && informacoes.modo !== 'indexeddb') motivo = 'modo-compatibilidade';
      else if (informacoes?.desbloqueado === false) motivo = 'armazenamento-bloqueado';
    }
    if (motivo) throw erroSincronizacaoPausada(motivo);
  }

  async function executarComCheckpoint(contexto, operacao) {
    verificarSincronizacaoAtiva(contexto);
    const resultado = await operacao();
    verificarSincronizacaoAtiva(contexto);
    return resultado;
  }

  // --- Conta ---------------------------------------------------------------
  async function criarContaComEmailSenha(email, senha) {
    const cred = await createUserWithEmailAndPassword(auth, email, senha);
    return cred.user;
  }
  async function entrarComEmailSenha(email, senha) {
    const cred = await signInWithEmailAndPassword(auth, email, senha);
    return cred.user;
  }
  async function entrarComGoogle() {
    const cred = await signInWithPopup(auth, new GoogleAuthProvider());
    return cred.user;
  }
  async function sair() {
    pausarSincronizacao('sessao-encerrada');
    limparChaveSincronizacao();
    if (auth) await signOutFirebase(auth);
  }
  function usuarioAtual() { return auth?.currentUser || null; }
  function aoMudarSessao(callback) { return onAuthStateChanged(auth, callback); }

  // --- Metadados de sincronização (salt + hash de verificação) --------------
  async function buscarMetadadoUsuario() {
    const uid = usuarioAtual()?.uid;
    if (!uid) return null;
    const snap = await getDoc(doc(db, 'usuarios', uid));
    return snap.exists() ? snap.data() : null;
  }

  async function existeChaveSincronizacaoConfigurada() {
    return Boolean(await buscarMetadadoUsuario());
  }

  // Primeira vez para esta conta: cria o salt, deriva hash + chave, grava no Firestore.
  async function configurarChaveSincronizacaoPelaPrimeiraVez(frase) {
    const uid = usuarioAtual()?.uid;
    if (!uid) throw new Error('Entre na sua conta antes de configurar a chave de sincronização.');
    const salBase64 = bytesBase64(crypto.getRandomValues(new Uint8Array(16)));
    const [hash, chave] = await Promise.all([
      derivarHashVerificacao(frase, salBase64, ITERACOES_SINCRONIZACAO),
      derivarChave(frase, salBase64, ITERACOES_SINCRONIZACAO)
    ]);
    exigirUsuario(uid);
    await setDoc(doc(db, 'usuarios', uid), {
      saltSincronizacao: salBase64,
      hashVerificacaoSincronizacao: hash,
      iteracoesSincronizacao: ITERACOES_SINCRONIZACAO,
      criadoEm: new Date().toISOString()
    });
    exigirUsuario(uid);
    definirChaveSincronizacao(chave, uid);
  }

  // Aparelho novo (ou nova sessão): confere a frase digitada contra o hash salvo.
  async function desbloquearChaveSincronizacao(frase) {
    const uid = usuarioAtual()?.uid;
    if (!uid) throw new Error('Entre na sua conta antes de desbloquear a sincronização.');
    const meta = await buscarMetadadoUsuario();
    exigirUsuario(uid);
    if (!meta) throw new Error('Ainda não existe uma chave de sincronização para esta conta.');
    const hash = await derivarHashVerificacao(frase, meta.saltSincronizacao, meta.iteracoesSincronizacao);
    exigirUsuario(uid);
    if (hash !== meta.hashVerificacaoSincronizacao) throw new Error('Chave de sincronização incorreta.');
    const chave = await derivarChave(frase, meta.saltSincronizacao, meta.iteracoesSincronizacao);
    exigirUsuario(uid);
    definirChaveSincronizacao(chave, uid);
  }

  // --- Envelope (mesmo formato de storage.js, cifrado com a chave de sync) --
  async function empacotar(valor, camposClaros, chave) {
    const claros = {}, resto = { ...valor };
    camposClaros.forEach(c => { claros[c] = resto[c]; delete resto[c]; });
    const envelope = await armazenamento.cifrarObjeto(chave, resto);
    return { ...claros, cifrado: true, iv: envelope.iv, dados: envelope.dados, atualizadoServidor: serverTimestamp() };
  }
  async function desempacotar(bruto, chave) {
    if (!bruto || !bruto.cifrado) return null;
    const resto = await armazenamento.decifrarObjeto(chave, bruto);
    const { cifrado, iv, dados, atualizadoServidor, ...claros } = bruto;
    return { ...claros, ...resto };
  }

  // --- Bookkeeping local de sincronização (não é segredo) -------------------
  function chaveEstadoSync(uid) { return `${CHAVE_ESTADO_SYNC}.${encodeURIComponent(uid)}`; }
  // Sempre relê: outra aba da mesma conta pode ter confirmado um tombstone desde
  // a última execução. O Web Lock abaixo impede que duas decisões sejam gravadas
  // ao mesmo tempo; a releitura impede usar um cache anterior ao lock.
  function estadoSyncLocal(uid) { let estado={};try { estado=JSON.parse(localStorage.getItem(chaveEstadoSync(uid)) || '{}'); } catch {}if(!estado||typeof estado!=='object'||Array.isArray(estado))estado={};return estado; }
  async function estadoSync(uid) {
    const duravel = await armazenamento.buscarEstadoSincronizacao?.(uid);
    if (duravel && typeof duravel === 'object' && !Array.isArray(duravel)) return duravel;
    const legado = estadoSyncLocal(uid);
    if (Object.keys(legado).length && armazenamento.salvarEstadoSincronizacao) await armazenamento.salvarEstadoSincronizacao(uid, legado);
    return legado;
  }
  async function salvarEstadoSync(uid, estado) {
    let salvoNoIndexedDB = false;
    if (armazenamento.salvarEstadoSincronizacao) { await armazenamento.salvarEstadoSincronizacao(uid, estado); salvoNoIndexedDB = true; }
    try { localStorage.setItem(chaveEstadoSync(uid), JSON.stringify(estado)); }
    catch (erro) { if (!salvoNoIndexedDB) throw erro; }
  }
  async function motivoVinculoContaLocal(uid) {
    const temVinculoDuravel = typeof armazenamento.vincularContaSincronizacao === 'function';
    let vinculada = null, espelhoLegivel = true;
    try { vinculada = localStorage.getItem(CHAVE_CONTA_DADOS_LOCAL); }
    catch { espelhoLegivel = false; }

    // Uma marca legada divergente ainda é evidência útil e falha fechada. Quando
    // não há divergência, porém, o owner do IndexedDB é a fonte autoritativa e o
    // localStorage passa a ser somente um espelho best-effort.
    if (vinculada && vinculada !== uid) return 'conta-local-diferente';
    if (temVinculoDuravel) {
      const motivoDuravel = await armazenamento.vincularContaSincronizacao(uid);
      if (motivoDuravel) return motivoDuravel;
      try { if (vinculada !== uid) localStorage.setItem(CHAVE_CONTA_DADOS_LOCAL, uid); } catch {}
      return null;
    }

    if (!espelhoLegivel) return 'vinculo-local-indisponivel';
    try {
      if (!vinculada) localStorage.setItem(CHAVE_CONTA_DADOS_LOCAL, uid);
      return localStorage.getItem(CHAVE_CONTA_DADOS_LOCAL) === uid ? null : 'vinculo-local-indisponivel';
    } catch { return 'vinculo-local-indisponivel'; }
  }

  async function confirmarMarca(contexto, bookkeeping, id, marca) {
    const existia = Object.prototype.hasOwnProperty.call(bookkeeping, id), anterior = bookkeeping[id];
    bookkeeping[id] = marca;
    try { await salvarEstadoSync(contexto.uid, contexto.estadoSync); }
    catch (erro) { if (existia) bookkeeping[id] = anterior; else delete bookkeeping[id]; throw erro; }
  }

  async function executarEConfirmar(contexto, operacao, confirmar, desfazer = null) {
    verificarSincronizacaoAtiva(contexto);
    const resultado = await operacao();
    try { await confirmar(resultado); }
    catch (erro) {
      if (desfazer) { try { await desfazer(); } catch (falha) { console.error('Não foi possível desfazer uma mutação sem marcador:', falha?.name || 'Erro'); } }
      throw erro;
    }
    verificarSincronizacaoAtiva(contexto);
    return resultado;
  }

  function assinaturaLocal(item) { return item ? (item.updatedAt || item.createdAt || null) : null; }
  function timestampServidor(valor) { return Number.isFinite(valor) ? valor : null; }
  function timestampServidorDoDocumento(bruto) {
    try { return timestampServidor(bruto?.atualizadoServidor?.toMillis?.()); }
    catch { return null; }
  }
  function servidorAvancouDesdeBaseComparavel(atual, anterior) {
    const atualValido = timestampServidor(atual), anteriorValido = timestampServidor(anterior);
    return atualValido !== null && anteriorValido !== null && atualValido > anteriorValido;
  }
  function servidorTemVersaoMaisNova(atual, anterior) {
    const atualValido = timestampServidor(atual), anteriorValido = timestampServidor(anterior);
    // Bookkeeping legado pode ter sido criado antes de armazenarmos remotoMs. Uma
    // versao atual carimbada pelo servidor e, nesse caso, evidencia de mudanca.
    return atualValido !== null && (anteriorValido === null || atualValido > anteriorValido);
  }
  function servidorNoMesmoInstante(a, b) {
    const aValido = timestampServidor(a), bValido = timestampServidor(b);
    return aValido !== null && bValido !== null && aValido === bValido;
  }
  function valorCanonico(valor) {
    if (Array.isArray(valor)) return valor.map(valorCanonico);
    if (valor && typeof valor === 'object') return Object.fromEntries(Object.keys(valor).filter(chave => chave !== CAMPO_OPERACAO_SYNC && valor[chave] !== undefined).sort().map(chave => [chave, valorCanonico(valor[chave])]));
    return valor;
  }
  function mesmoConteudo(a, b) { try { return JSON.stringify(valorCanonico(a)) === JSON.stringify(valorCanonico(b)); } catch { return false; } }

  function identidadeTombstonePendente(marca) {
    if (typeof marca?.tombstonePendente !== 'string' || !marca.tombstonePendente) return null;
    return {
      excluidoEm: marca.tombstonePendente,
      tombstoneId: typeof marca.tombstoneIdPendente === 'string' && marca.tombstoneIdPendente ? marca.tombstoneIdPendente : null
    };
  }
  function marcaTombstonePendente(remotoMs, identidade) {
    const marca = { remotoMs: timestampServidor(remotoMs), local: null, tombstonePendente: identidade.excluidoEm };
    if (identidade.tombstoneId) marca.tombstoneIdPendente = identidade.tombstoneId;
    return marca;
  }
  function marcaTombstoneConfirmado(remotoMs, identidade) {
    const marca = { remotoMs: timestampServidor(remotoMs), local: null, tombstone: identidade.excluidoEm || null };
    if (identidade.tombstoneId) marca.tombstoneId = identidade.tombstoneId;
    return marca;
  }

  async function aplicarLocalEConfirmar(contexto, nomeColecao, config, bookkeeping, id, localOriginal, assinaturaEsperada, acao, item, marca) {
    verificarSincronizacaoAtiva(contexto);
    const estadoNovo = { ...contexto.estadoSync, [nomeColecao]: { ...bookkeeping, [id]: marca } };
    if (armazenamento.aplicarMutacaoSincronizacao) {
      const resultado = await armazenamento.aplicarMutacaoSincronizacao({ uid: contexto.uid, colecao: nomeColecao, id, assinaturaEsperada, acao, item, estadoSync: estadoNovo });
      if (!resultado?.aplicada) throw erroSincronizacaoPausada(resultado?.motivo || 'dados-locais-alterados');
      bookkeeping[id] = marca;
      contexto.estadoSync[nomeColecao] = bookkeeping;
      try { localStorage.setItem(chaveEstadoSync(contexto.uid), JSON.stringify(contexto.estadoSync)); } catch {}
      verificarSincronizacaoAtiva(contexto);
      return;
    }

    // Compatibilidade para implementações antigas/testes: revalida imediatamente
    // antes do efeito e restaura o valor anterior se o marcador não puder persistir.
    const atuais = await executarComCheckpoint(contexto, () => config.buscarTodosLocal());
    const atual = atuais.find(valor => valor.id === id) || null;
    if (assinaturaLocal(atual) !== assinaturaEsperada) throw erroSincronizacaoPausada('dados-locais-alterados');
    const operacao = acao === 'salvar' ? () => config.salvarLocal(item) : () => config.excluirLocal(id);
    const desfazer = async () => {
      if (localOriginal) await config.salvarLocal(localOriginal);
      else if (acao === 'salvar' && config.excluirLocal) await config.excluirLocal(id);
    };
    await executarEConfirmar(contexto, operacao, () => confirmarMarca(contexto, bookkeeping, id, marca), desfazer);
  }

  async function enviarDocumento(contexto, nomeColecao, id, valorClaro, antesDeEnviar, aoConfirmar) {
    await antesDeEnviar();
    const envelope = await executarComCheckpoint(contexto, () => empacotar(valorClaro, ['id'], contexto.chave));
    await executarEConfirmar(contexto, () => setDoc(doc(db, 'usuarios', contexto.uid, nomeColecao, id), envelope), aoConfirmar);
  }
  async function publicarDocumento(contexto, nomeColecao, id, valorClaro, bookkeeping, remotoMsBase = null, tombstoneSuperado = null) {
    const assinatura = assinaturaLocal(valorClaro);
    const operacaoId = novoIdentificadorCausal();
    const referenciaLocal = await executarComCheckpoint(contexto, () => armazenamento.cifrarObjeto(contexto.chave, { valor: valorClaro }));
    const uploadPendente = { assinatura, operacaoId, referenciaLocal };
    if (tombstoneSuperado) uploadPendente.tombstoneSuperado = tombstoneSuperado;
    await enviarDocumento(
      contexto, nomeColecao, id, { ...valorClaro, [CAMPO_OPERACAO_SYNC]: operacaoId },
      () => confirmarMarca(contexto, bookkeeping, id, { remotoMs: remotoMsBase, local: assinatura, uploadPendente }),
      // O setDoc confirma o efeito, mas não devolve o serverTimestamp resolvido.
      // Mantemos a base e a identidade até uma leitura observar esta operação.
      () => confirmarMarca(contexto, bookkeeping, id, { remotoMs: remotoMsBase, local: assinatura, uploadConfirmado: uploadPendente })
    );
  }
  async function enviarTombstone(contexto, nomeColecao, id, identidadeExistente, antesDeEnviar, aoConfirmar) {
    const identidade = {
      excluidoEm: identidadeExistente?.excluidoEm || new Date().toISOString(),
      tombstoneId: identidadeExistente?.tombstoneId || novoIdentificadorCausal()
    };
    // Persiste a identidade antes do efeito externo. Se a aba encerrar logo após
    // o Firestore confirmar, uma recriação local já será reconhecida como nova e
    // não será apagada pelo tombstone recém-enviado.
    if (antesDeEnviar) await antesDeEnviar(identidade);
    const envelope = await executarComCheckpoint(contexto, () => empacotar({ id, excluido: true, excluidoEm: identidade.excluidoEm, tombstoneId: identidade.tombstoneId }, ['id'], contexto.chave));
    await executarEConfirmar(contexto, () => setDoc(doc(db, 'usuarios', contexto.uid, nomeColecao, id), envelope), () => aoConfirmar(identidade));
    return identidade;
  }

  // Sincroniza uma coleção (last-write-wins por documento, com exclusão via
  // tombstone para não "ressuscitar" localmente algo apagado em outro aparelho).
  async function sincronizarColecao(contexto, nomeColecao, config, bookkeeping) {
    const locais = await executarComCheckpoint(contexto, () => config.buscarTodosLocal());
    const localPorId = new Map(locais.map(r => [r.id, r]));

    const snapshotRemoto = await executarComCheckpoint(contexto, () => getDocs(collection(db, 'usuarios', contexto.uid, nomeColecao)));
    const remotoPorId = new Map();
    for (const docSnap of snapshotRemoto.docs) {
      verificarSincronizacaoAtiva(contexto);
      const bruto = docSnap.data();
      const claro = await executarComCheckpoint(contexto, () => desempacotar(bruto, contexto.chave));
      if (claro) {
        const operacaoId = typeof claro[CAMPO_OPERACAO_SYNC] === 'string' ? claro[CAMPO_OPERACAO_SYNC] : null;
        delete claro[CAMPO_OPERACAO_SYNC];
        remotoPorId.set(docSnap.id, { claro, operacaoId, atualizadoEmMs: timestampServidorDoDocumento(bruto) });
      }
    }

    const todosIds = new Set([...localPorId.keys(), ...remotoPorId.keys(), ...Object.entries(bookkeeping).filter(([, marca]) => (typeof marca?.tombstonePendente === 'string' && marca.tombstonePendente) || (marca?.uploadPendente && Object.prototype.hasOwnProperty.call(marca.uploadPendente, 'assinatura')) || (marca?.uploadConfirmado && Object.prototype.hasOwnProperty.call(marca.uploadConfirmado, 'assinatura'))).map(([id]) => id)]);
    for (const id of todosIds) {
      verificarSincronizacaoAtiva(contexto);
      const local = localPorId.get(id) || null;
      const remoto = remotoPorId.get(id) || null;
      const marcaConhecida = bookkeeping[id] || null;
      const localAssinatura = local ? (local.updatedAt || local.createdAt || null) : null;
      const identidadePendente = identidadeTombstonePendente(marcaConhecida);
      const tombstonePendente = identidadePendente?.excluidoEm || null;
      const uploadPendente = marcaConhecida?.uploadPendente && Object.prototype.hasOwnProperty.call(marcaConhecida.uploadPendente, 'assinatura')
        ? marcaConhecida.uploadPendente
        : marcaConhecida?.uploadConfirmado && Object.prototype.hasOwnProperty.call(marcaConhecida.uploadConfirmado, 'assinatura') ? marcaConhecida.uploadConfirmado : null;

      if (uploadPendente && !remoto?.claro?.excluido) {
        const assinaturaPendente = uploadPendente.assinatura;
        const assinaturaRemota = remoto ? assinaturaLocal(remoto.claro) : null;
        const remotoConfirmaUpload = Boolean(remoto && (uploadPendente.operacaoId ? remoto.operacaoId === uploadPendente.operacaoId : assinaturaRemota === assinaturaPendente));
        let localCorrespondeUpload = localAssinatura === assinaturaPendente;
        if (local && uploadPendente.referenciaLocal?.iv && uploadPendente.referenciaLocal?.dados) {
          try {
            const referencia = await executarComCheckpoint(contexto, () => armazenamento.decifrarObjeto(contexto.chave, uploadPendente.referenciaLocal));
            localCorrespondeUpload = mesmoConteudo(local, referencia?.valor);
          } catch { localCorrespondeUpload = false; }
        } else if (local && remotoConfirmaUpload) {
          // Journals legados não possuem a referência cifrada. Só os encerramos
          // por assinatura quando o conteúdo observado também converge.
          localCorrespondeUpload = mesmoConteudo(local, remoto.claro);
        }
        if (local) {
          if (remotoConfirmaUpload && localCorrespondeUpload) {
            await confirmarMarca(contexto, bookkeeping, id, { remotoMs: remoto.atualizadoEmMs, local: localAssinatura });
          } else if (remoto && localCorrespondeUpload && !remotoConfirmaUpload && servidorAvancouDesdeBaseComparavel(remoto.atualizadoEmMs, marcaConhecida.remotoMs)) {
            await aplicarLocalEConfirmar(contexto, nomeColecao, config, bookkeeping, id, local, localAssinatura, 'salvar', remoto.claro, { remotoMs: remoto.atualizadoEmMs, local: assinaturaRemota });
          } else {
            await publicarDocumento(contexto, nomeColecao, id, local, bookkeeping, remoto ? remoto.atualizadoEmMs : (marcaConhecida.remotoMs ?? null), uploadPendente.tombstoneSuperado || null);
          }
        } else if (config.excluirLocal) {
          await enviarTombstone(
            contexto, nomeColecao, id, null,
            identidade => confirmarMarca(contexto, bookkeeping, id, marcaTombstonePendente(remoto ? remoto.atualizadoEmMs : (marcaConhecida.remotoMs ?? null), identidade)),
            identidade => confirmarMarca(contexto, bookkeeping, id, marcaTombstoneConfirmado(remoto ? remoto.atualizadoEmMs : (marcaConhecida.remotoMs ?? null), identidade))
          );
        } else if (remoto) {
          await aplicarLocalEConfirmar(contexto, nomeColecao, config, bookkeeping, id, null, null, 'salvar', remoto.claro, { remotoMs: remoto.atualizadoEmMs, local: assinaturaRemota });
        } else {
          await confirmarMarca(contexto, bookkeeping, id, { remotoMs: marcaConhecida.remotoMs ?? null, local: null });
        }
        continue;
      }

      if (!local && !remoto && tombstonePendente) {
        await enviarTombstone(
          contexto, nomeColecao, id, identidadePendente,
          identidade => confirmarMarca(contexto, bookkeeping, id, marcaTombstonePendente(marcaConhecida.remotoMs, identidade)),
          identidade => confirmarMarca(contexto, bookkeeping, id, marcaTombstoneConfirmado(marcaConhecida.remotoMs, identidade))
        );
        continue;
      }

      if (remoto?.claro?.excluido) {
        // Journals pendentes so podem inferir uma versao posterior comparando-a
        // com uma base finita. Sem journal, remotoMs nulo e apenas bookkeeping
        // legado e a versao remota atual precisa ser importada normalmente.
        const temJournalPendente = Boolean(tombstonePendente || uploadPendente);
        const remotoMudou = !marcaConhecida || (temJournalPendente
          ? servidorAvancouDesdeBaseComparavel(remoto.atualizadoEmMs, marcaConhecida.remotoMs)
          : servidorTemVersaoMaisNova(remoto.atualizadoEmMs, marcaConhecida.remotoMs));
        const tokenConhecido = (typeof marcaConhecida?.tombstone === 'string' && marcaConhecida.tombstone) || tombstonePendente;
        const tombstoneIdConhecido = (typeof marcaConhecida?.tombstoneId === 'string' && marcaConhecida.tombstoneId) || identidadePendente?.tombstoneId || null;
        const tokenRemoto = typeof remoto.claro.excluidoEm === 'string' && remoto.claro.excluidoEm;
        const tombstoneIdRemoto = typeof remoto.claro.tombstoneId === 'string' && remoto.claro.tombstoneId;
        const tombstoneSuperado = uploadPendente?.tombstoneSuperado || null;
        const idSuperado = typeof tombstoneSuperado?.tombstoneId === 'string' && tombstoneSuperado.tombstoneId;
        const tokenSuperado = typeof tombstoneSuperado?.token === 'string' && tombstoneSuperado.token;
        let mesmoTombstoneSuperado = false;
        if (tombstoneSuperado) {
          if (tombstoneIdRemoto || idSuperado) mesmoTombstoneSuperado = Boolean(tombstoneIdRemoto && idSuperado && tombstoneIdRemoto === idSuperado);
          else if (tokenRemoto || tokenSuperado) mesmoTombstoneSuperado = Boolean(tokenRemoto && tokenSuperado && tokenRemoto === tokenSuperado);
          else mesmoTombstoneSuperado = servidorNoMesmoInstante(tombstoneSuperado.remotoMs, remoto.atualizadoEmMs) || remoto.atualizadoEmMs === null;
        }
        let mesmoTombstoneConhecido = false;
        if (tombstoneIdRemoto || tombstoneIdConhecido) mesmoTombstoneConhecido = Boolean(tombstoneIdRemoto && tombstoneIdConhecido && tombstoneIdRemoto === tombstoneIdConhecido);
        else if (tokenRemoto || tokenConhecido) mesmoTombstoneConhecido = Boolean(tokenRemoto && tokenConhecido && tokenRemoto === tokenConhecido);
        else if (marcaConhecida && Object.prototype.hasOwnProperty.call(marcaConhecida, 'tombstone')) mesmoTombstoneConhecido = servidorNoMesmoInstante(marcaConhecida.remotoMs, remoto.atualizadoEmMs);
        const mesmoTombstone = mesmoTombstoneConhecido || mesmoTombstoneSuperado;
        // IDs aleatórios são causais. `excluidoEm` e o timestamp do servidor só
        // identificam envelopes legados que ainda não carregavam tombstoneId.
        const idsIncompativeis = Boolean(tombstoneIdRemoto || tombstoneIdConhecido) && !(tombstoneIdRemoto && tombstoneIdConhecido && tombstoneIdRemoto === tombstoneIdConhecido);
        const tokensIncompativeis = !tombstoneIdRemoto && !tombstoneIdConhecido && Boolean(tokenRemoto && tokenConhecido && tokenRemoto !== tokenConhecido);
        const tombstoneNovo = mesmoTombstone ? false : idsIncompativeis || tokensIncompativeis || remotoMudou;
        const localFoiRecriado = Boolean(local && marcaConhecida && (marcaConhecida.local === null || mesmoTombstoneSuperado));
        if (localFoiRecriado && !tombstoneNovo) {
          // IDs fixos (plano/perfil) podem ser recriados depois de uma exclusão.
          // Um tombstone já conhecido não deve apagar essa nova versão local.
          await publicarDocumento(contexto, nomeColecao, id, local, bookkeeping, remoto.atualizadoEmMs, { tombstoneId: tombstoneIdRemoto || null, token: tokenRemoto || null, remotoMs: remoto.atualizadoEmMs });
        } else {
          const marca = marcaTombstoneConfirmado(remoto.atualizadoEmMs, { excluidoEm: tokenRemoto || null, tombstoneId: tombstoneIdRemoto || null });
          if (local && config.excluirLocal) await aplicarLocalEConfirmar(contexto, nomeColecao, config, bookkeeping, id, local, localAssinatura, 'excluir', null, marca);
          else await confirmarMarca(contexto, bookkeeping, id, marca);
        }
        continue;
      }
      if (local && !remoto) {
        await publicarDocumento(contexto, nomeColecao, id, local, bookkeeping, marcaConhecida?.remotoMs ?? null);
        continue;
      }
      if (!local && remoto) {
        if (tombstonePendente) {
          if (servidorAvancouDesdeBaseComparavel(remoto.atualizadoEmMs, marcaConhecida.remotoMs)) {
            // O tombstone pode ter confirmado antes de o ack local falhar. Um
            // documento vivo posterior à base é uma recriação remota, não motivo
            // para repetir a exclusão ambígua.
            await aplicarLocalEConfirmar(contexto, nomeColecao, config, bookkeeping, id, null, null, 'salvar', remoto.claro, { remotoMs: remoto.atualizadoEmMs, local: assinaturaLocal(remoto.claro) });
          } else {
            await enviarTombstone(
              contexto, nomeColecao, id, identidadePendente,
              identidade => confirmarMarca(contexto, bookkeeping, id, marcaTombstonePendente(marcaConhecida.remotoMs, identidade)),
              identidade => confirmarMarca(contexto, bookkeeping, id, marcaTombstoneConfirmado(marcaConhecida.remotoMs, identidade))
            );
          }
        } else if (marcaConhecida?.local != null && config.excluirLocal) {
          // já sincronizamos este registro antes; sumiu localmente => foi excluído aqui
          await enviarTombstone(
            contexto, nomeColecao, id, null,
            identidade => confirmarMarca(contexto, bookkeeping, id, marcaTombstonePendente(remoto.atualizadoEmMs, identidade)),
            identidade => confirmarMarca(contexto, bookkeeping, id, marcaTombstoneConfirmado(remoto.atualizadoEmMs, identidade))
          );
        } else {
          // `local:null` significa que o tombstone anterior já havia sido
          // observado; um documento vivo agora é uma recriação remota.
          await aplicarLocalEConfirmar(contexto, nomeColecao, config, bookkeeping, id, null, null, 'salvar', remoto.claro, { remotoMs: remoto.atualizadoEmMs, local: remoto.claro.updatedAt || remoto.claro.createdAt || null });
        }
        continue;
      }
      // existe dos dois lados
      const localMudou = localAssinatura !== (marcaConhecida?.local ?? null);
      const remotoMudou = !marcaConhecida || servidorTemVersaoMaisNova(remoto.atualizadoEmMs, marcaConhecida.remotoMs);
      if (remotoMudou && !localMudou) {
        await aplicarLocalEConfirmar(contexto, nomeColecao, config, bookkeeping, id, local, localAssinatura, 'salvar', remoto.claro, { remotoMs: remoto.atualizadoEmMs, local: remoto.claro.updatedAt || remoto.claro.createdAt || null });
      } else if (localMudou && !remotoMudou) {
        await publicarDocumento(contexto, nomeColecao, id, local, bookkeeping, remoto.atualizadoEmMs);
      } else if (localMudou && remotoMudou) {
        // conflito real (mudou nos dois aparelhos desde a última sincronização):
        // a versão com carimbo de servidor mais recente decide, de forma previsível.
        await aplicarLocalEConfirmar(contexto, nomeColecao, config, bookkeeping, id, local, localAssinatura, 'salvar', remoto.claro, { remotoMs: remoto.atualizadoEmMs, local: remoto.claro.updatedAt || remoto.claro.createdAt || null });
      }
      // nenhum dos dois mudou: nada a fazer
    }
  }

  async function executarSincronizacao() {
    const uid = usuarioAtual()?.uid;
    if (!uid || !temChaveSincronizacao() || !armazenamento) return { pausado: true, motivo: 'configuracao-incompleta' };
    try {
      const informacoes = armazenamento.informacoes?.();
      if (informacoes?.modo && informacoes.modo !== 'indexeddb') return { pausado: true, motivo: 'modo-compatibilidade' };
      if (informacoes?.desbloqueado === false) return { pausado: true, motivo: 'armazenamento-bloqueado' };
      const contexto = { uid, chave: chaveSincronizacao, geracao: geracaoSincronizacao, estadoSync: null };
      const motivoVinculo = await executarComCheckpoint(contexto, () => motivoVinculoContaLocal(uid));
      if (motivoVinculo) return { pausado: true, motivo: motivoVinculo };
      const estado = await executarComCheckpoint(contexto, () => estadoSync(uid));
      contexto.estadoSync = estado;
      ultimoErro = null;
      const colecoes = definirColecoes(armazenamento);
      for (const nomeColecao of Object.keys(colecoes)) {
        const bookkeeping = estado[nomeColecao] || (estado[nomeColecao] = {});
        try { await sincronizarColecao(contexto, nomeColecao, colecoes[nomeColecao], bookkeeping); }
        catch (erro) { if (erro?.name === 'SyncPausedError') throw erro; console.error(`Sincronização de ${nomeColecao} falhou:`, erro?.name || 'Erro', erro?.message || ''); ultimoErro = `${nomeColecao}: ${erro?.message || 'erro desconhecido'}`; }
      }
      verificarSincronizacaoAtiva(contexto);
      ultimaSincronizacao = new Date().toISOString();
      return { ok: !ultimoErro, erro: ultimoErro, quando: ultimaSincronizacao };
    } catch (erro) {
      if (erro?.name === 'SyncPausedError') return { pausado: true, motivo: erro.motivo };
      console.error('Não foi possível preparar a sincronização:', erro?.name || 'Erro', erro?.message || '');
      ultimoErro = `sincronização: ${erro?.message || 'erro desconhecido'}`;
      return { ok: false, erro: ultimoErro, quando: null };
    }
  }

  async function sincronizarAgora() {
    if (operacaoSincronizacaoEmAndamento) return { pausado: true, motivo: 'em-andamento' };
    operacaoSincronizacaoEmAndamento = true;
    try {
      const uidAoEnfileirar = usuarioAtual()?.uid || null;
      const bloqueios = globalThis.navigator?.locks;
      const executarNaSessaoCapturada = async () => {
        if ((usuarioAtual()?.uid || null) !== uidAoEnfileirar) return { pausado: true, motivo: 'sessao-alterada' };
        return executarSincronizacao();
      };
      if (!bloqueios?.request) return await executarNaSessaoCapturada();
      // O recurso protegido é o conjunto local inteiro, não uma conta: isso também
      // torna atômica a primeira vinculação do dataset quando duas contas aparecem
      // em abas diferentes.
      return await bloqueios.request(`${PREFIXO_BLOQUEIO_SYNC}dataset-local`, { mode: 'exclusive' }, executarNaSessaoCapturada);
    } finally {
      operacaoSincronizacaoEmAndamento = false;
    }
  }

  function status() {
    return {
      logado: Boolean(usuarioAtual()),
      email: usuarioAtual()?.email || null,
      chaveSincronizacaoPronta: temChaveSincronizacao(),
      ultimaSincronizacao,
      ultimoErro,
      emAndamento: operacaoSincronizacaoEmAndamento
    };
  }

  return {
    inicializar,
    criarContaComEmailSenha, entrarComEmailSenha, entrarComGoogle, sair, usuarioAtual, aoMudarSessao,
    existeChaveSincronizacaoConfigurada, configurarChaveSincronizacaoPelaPrimeiraVez, desbloquearChaveSincronizacao,
    definirChaveSincronizacao, limparChaveSincronizacao, temChaveSincronizacao, pausarSincronizacao,
    sincronizarAgora, status
  };
})();
