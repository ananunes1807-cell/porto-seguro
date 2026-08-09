'use strict';

// Camada única de persistência do diário. A interface nunca acessa IndexedDB diretamente.
window.PortoSeguroStorage = (() => {
  const NOME_BANCO = 'portoSeguroDB';
  const VERSAO_BANCO = 5;
  const STORE_REGISTROS = 'registros';
  const STORE_METADADOS = 'metadados';
  const STORE_PLANOS = 'planosSeguranca';
  const STORE_ACOLHIMENTO = 'caixaAcolhimento';
  const STORE_AUDIOS = 'audiosDiario';
  const STORE_PERFIL = 'perfilAcolhimento';
  const STORE_FEEDBACK = 'feedbackApoio';
  const STORE_RELATORIOS = 'relatoriosSalvos';
  const LIMITE_AUDIO_BYTES = 8_000_000;
  const META_MIGRACAO = 'migracaoLocalStorageV1';
  const META_CRIPTO = 'criptografiaV1';
  const PREFIXO_META_SYNC = 'syncEstadoV1:';
  const META_CONTA_SYNC = 'syncContaDadosV1';
  const CHAVE_FALLBACK_SUJO = 'portoSeguro.fallbackDirty.v1';
  const NOME_BLOQUEIO_ENTRE_ABAS = 'portoSeguro.storage.v1';
  let banco = null;
  let promessaReabertura = null;
  let modo = 'indexeddb';
  let configuracao = null;
  let chaveAtual = null; // CryptoKey AES-GCM em memória; nunca é persistida. Ausente = dados em texto simples.
  let criptografiaConfigurada = false;
  let revisaoCriptografiaLocal = null;
  let estadoCriptografiaConhecido = false;
  let estadoAssociadoChaveAtual = null;
  let chaveAguardandoAssociacao = false;
  let filaOperacoesCriticas = Promise.resolve();

  function serializarOperacao(operacao) {
    const atual = filaOperacoesCriticas.then(operacao, operacao);
    filaOperacoesCriticas = atual.catch(() => {});
    return atual;
  }

  async function executarComBloqueioEntreAbas(operacao) {
    const bloqueios = globalThis.navigator?.locks;
    if (!bloqueios?.request) return operacao();
    return bloqueios.request(NOME_BLOQUEIO_ENTRE_ABAS, { mode: 'exclusive' }, operacao);
  }

  // A fila protege chamadas desta aba. Web Locks estende a mesma exclusão para
  // outras abas da origem, mantendo marker + snapshot e reconciliação como uma
  // única região crítica. Sem isso, uma aba poderia confirmar B enquanto outra
  // ainda estivesse entre o marker C e a cópia C, reaplicando uma substituição.
  function operacaoCritica(funcao) { return (...args) => serializarOperacao(() => executarComBloqueioEntreAbas(() => funcao(...args))); }
  function operacaoCriticaDados(funcao) {
    return (...args) => serializarOperacao(() => executarComBloqueioEntreAbas(async () => {
      await revalidarEstadoCriptografia();
      return funcao(...args);
    }));
  }
  function operacaoCriticaTransicaoCriptografia(funcao) {
    return (...args) => {
      // O snapshot é capturado na invocação, não apenas quando a chamada
      // finalmente obtém o lock. Assim, uma transição enfileirada não adota
      // silenciosamente a revisão criada por outra aba enquanto aguardava.
      const estadoEsperado = capturarEstadoCriptografiaLocal();
      return serializarOperacao(() => executarComBloqueioEntreAbas(() => funcao(...args, estadoEsperado)));
    };
  }

  function requisicao(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Falha em uma operação do IndexedDB.'));
    });
  }

  function concluirTransacao(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error('A transação foi cancelada.'));
      tx.onerror = () => reject(tx.error || new Error('A transação falhou.'));
    });
  }

  // A atualização de esquema acontece somente aqui.
  function abrirBanco() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('IndexedDB indisponível.'));
      const abertura = indexedDB.open(NOME_BANCO, VERSAO_BANCO);
      abertura.onupgradeneeded = () => {
        const db = abertura.result;
        const registros = db.objectStoreNames.contains(STORE_REGISTROS)
          ? abertura.transaction.objectStore(STORE_REGISTROS)
          : db.createObjectStore(STORE_REGISTROS, { keyPath: 'id' });
        if (!registros.indexNames.contains('porCriacao')) registros.createIndex('porCriacao', 'createdAt');
        if (!registros.indexNames.contains('porAtualizacao')) registros.createIndex('porAtualizacao', 'updatedAt');
        if (!registros.indexNames.contains('porSentimento')) registros.createIndex('porSentimento', 'feeling');
        if (!registros.indexNames.contains('porSentimentos')) registros.createIndex('porSentimentos', 'feelings', { multiEntry: true });
        if (!db.objectStoreNames.contains(STORE_METADADOS)) db.createObjectStore(STORE_METADADOS, { keyPath: 'key' });
        if (!db.objectStoreNames.contains(STORE_PLANOS)) db.createObjectStore(STORE_PLANOS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_ACOLHIMENTO)) db.createObjectStore(STORE_ACOLHIMENTO, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_AUDIOS)) db.createObjectStore(STORE_AUDIOS, { keyPath: 'recordId' });
        if (!db.objectStoreNames.contains(STORE_PERFIL)) db.createObjectStore(STORE_PERFIL, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_FEEDBACK)) db.createObjectStore(STORE_FEEDBACK, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_RELATORIOS)) db.createObjectStore(STORE_RELATORIOS, { keyPath: 'id' });
      };
      abertura.onsuccess = () => {
        banco = abertura.result;
        // Se outra aba precisar atualizar o esquema, ou se os dados deste site forem apagados
        // enquanto o app está aberto, a conexão fecha e a referência é limpa: a próxima operação
        // reabre sozinha em vez de ficar presa com uma conexão morta (veja obterBanco()).
        banco.onversionchange = () => { banco.close(); banco = null; };
        banco.onclose = () => { banco = null; };
        resolve(banco);
      };
      abertura.onerror = () => reject(abertura.error || new Error('Não foi possível abrir o banco local.'));
      abertura.onblocked = () => reject(new Error('A atualização do banco foi bloqueada por outra aba.'));
    });
  }

  // Toda operação deve pegar o banco por aqui, nunca ler a variável `banco` direto:
  // se a conexão tiver caído (fechamento externo), reabre automaticamente.
  async function obterBanco() {
    if (banco) return banco;
    if (!promessaReabertura) promessaReabertura = abrirBanco().finally(() => { promessaReabertura = null; });
    return promessaReabertura;
  }

  // --- Criptografia local (AES-GCM 256, chave derivada do PIN) -------------
  // Cada registro guarda seus campos-chave em claro (necessários como keyPath do
  // IndexedDB) e o restante cifrado em `{iv, dados}`. Sem PIN configurado, `chaveAtual`
  // permanece nula e tudo é lido/gravado em texto simples, como antes desta camada.

  function bytesBase64(bytes) { return btoa(String.fromCharCode(...bytes)); }
  function base64Bytes(b64) { return Uint8Array.from(atob(b64), c => c.charCodeAt(0)); }

  async function definirChave(chave, estadoEsperadoExplicito, estadoEsperadoInvocacao) {
    if (!chave) { limparChave(); return; }
    const possuiEstadoEsperadoExplicito = estadoEsperadoExplicito !== undefined && estadoEsperadoExplicito !== null;
    if (modo === 'localStorage') {
      // Um token capturado antes do KDF precisa ser conferido no IndexedDB. Se a
      // camada caiu para o fallback nesse intervalo, não há como confirmar que a
      // proteção continua na mesma revisão; guardar a chave para associá-la mais
      // tarde transformaria uma falha transitória em uma ativação insegura.
      if (possuiEstadoEsperadoExplicito) throw erroEstadoCriptografiaAlterado();
      chaveAtual = chave;
      estadoAssociadoChaveAtual = null;
      chaveAguardandoAssociacao = true;
      return;
    }

    try {
      const meta = await buscarMetadado(META_CRIPTO);
      const estadoAtual = estadoDoMetaCriptografia(meta);
      const capturaAnteriorIndisponivel = estadoEsperadoExplicito?.indisponivel === true;
      const estadoEsperadoExplicitoNormalizado = normalizarEstadoCriptografia(estadoEsperadoExplicito);
      const estadoEsperado = estadoEsperadoExplicitoNormalizado || estadoEsperadoInvocacao;
      const mudouDeFormaPerigosa = Boolean(estadoEsperado
        && !mesmoEstadoCriptografia(estadoEsperado, estadoAtual)
        // Uma aba ainda plaintext pode estar apenas descobrindo um banco já
        // ativo. O token explícito capturado antes do KDF não recebe exceção.
        && (estadoEsperadoExplicitoNormalizado || estadoEsperado.ativada || !estadoAtual.ativada));
      if (capturaAnteriorIndisponivel || mudouDeFormaPerigosa) {
        invalidarChaveEAdotarMeta(meta);
        throw erroEstadoCriptografiaAlterado();
      }
      chaveAtual = chave;
      estadoAssociadoChaveAtual = estadoAtual;
      chaveAguardandoAssociacao = false;
      adotarEstadoCriptografia(meta);
    } catch (erro) {
      // Antes de `inicializar`, o IndexedDB ainda pode estar indisponível. A
      // chave fica explicitamente sem associação e só poderá ser usada depois
      // que a inicialização conseguir vinculá-la a um meta lido sob o lock.
      if (!configuracao && !possuiEstadoEsperadoExplicito && erro?.name !== 'CryptoStateChangedError') {
        chaveAtual = chave;
        estadoAssociadoChaveAtual = null;
        chaveAguardandoAssociacao = true;
        return;
      }
      throw erro;
    }
  }
  function limparChave() {
    chaveAtual = null;
    estadoAssociadoChaveAtual = null;
    chaveAguardandoAssociacao = false;
  }
  function temChave() { return chaveAtual !== null; }

  async function cifrarObjeto(chave, objeto) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = new TextEncoder().encode(JSON.stringify(objeto));
    const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, bytes));
    return { iv: bytesBase64(iv), dados: bytesBase64(cifrado) };
  }

  async function decifrarObjeto(chave, envelope) {
    const iv = base64Bytes(envelope.iv), dados = base64Bytes(envelope.dados);
    const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, chave, dados);
    return JSON.parse(new TextDecoder().decode(claro));
  }

  async function cifrarBlob(chave, blob) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, bytes));
    const combinado = new Uint8Array(iv.length + cifrado.length);
    combinado.set(iv);
    combinado.set(cifrado, iv.length);
    return new Blob([combinado], { type: 'application/octet-stream' });
  }

  async function decifrarBlob(chave, blobCifrado, tipoOriginal) {
    const bytes = new Uint8Array(await blobCifrado.arrayBuffer());
    const iv = bytes.slice(0, 12), dados = bytes.slice(12);
    const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, chave, dados);
    return new Blob([claro], { type: tipoOriginal || 'application/octet-stream' });
  }

  // Envelopa/desenvelopa registros simples (sem Blob), mantendo `camposClaros` fora da cifra.
  async function empacotarGenerico(valor, camposClaros, chave) {
    if (!chave) return valor;
    const claros = {}, resto = { ...valor };
    camposClaros.forEach(c => { claros[c] = resto[c]; delete resto[c]; });
    const envelope = await cifrarObjeto(chave, resto);
    return { ...claros, cifrado: true, iv: envelope.iv, dados: envelope.dados };
  }

  async function desempacotarGenerico(bruto, chave) {
    if (!bruto || !bruto.cifrado) return bruto;
    if (!chave) throw erroChaveCriptografiaAusente();
    const resto = await decifrarObjeto(chave, bruto);
    const { cifrado, iv, dados, ...claros } = bruto;
    return { ...claros, ...resto };
  }

  // Caixa de acolhimento tem campos de Blob (foto/áudio) que não cabem no JSON cifrado.
  async function empacotarCaixaGenerico(caixa, chave) {
    if (!chave) return caixa;
    const { id, photo, audio, ...resto } = caixa;
    const envelope = await cifrarObjeto(chave, resto);
    const photoCifrada = photo instanceof Blob ? await cifrarBlob(chave, photo) : null;
    const audioCifrado = audio instanceof Blob ? await cifrarBlob(chave, audio) : null;
    return { id, cifrado: true, iv: envelope.iv, dados: envelope.dados, photo: photoCifrada, photoTipo: photo instanceof Blob ? photo.type : null, audio: audioCifrado, audioTipo: audio instanceof Blob ? audio.type : null };
  }

  async function desempacotarCaixaGenerico(bruto, chave) {
    if (!bruto || !bruto.cifrado) return bruto;
    if (!chave) throw erroChaveCriptografiaAusente();
    const resto = await decifrarObjeto(chave, bruto);
    const photo = bruto.photo instanceof Blob ? await decifrarBlob(chave, bruto.photo, bruto.photoTipo) : null;
    const audio = bruto.audio instanceof Blob ? await decifrarBlob(chave, bruto.audio, bruto.audioTipo) : null;
    return { id: bruto.id, ...resto, photo, audio };
  }

  async function empacotarAudioGenerico(item, chave) {
    if (!chave) return item;
    const blobCifrado = await cifrarBlob(chave, item.blob);
    return { recordId: item.recordId, cifrado: true, blob: blobCifrado, tipoOriginal: item.blob.type, createdAt: item.createdAt };
  }

  function validarAudioDiario(blob) {
    if (!(blob instanceof Blob) || blob.size <= 0) {
      const erro = new Error('O arquivo de áudio está vazio ou é inválido.');
      erro.name = 'InvalidAudioError';
      throw erro;
    }
    if (blob.size > LIMITE_AUDIO_BYTES) {
      const erro = new Error('O arquivo de áudio passou do limite de 8 MB.');
      erro.name = 'AudioTooLargeError';
      throw erro;
    }
    if (blob.type && !blob.type.toLowerCase().startsWith('audio/')) {
      const erro = new Error('O formato recebido não é de áudio.');
      erro.name = 'InvalidAudioError';
      throw erro;
    }
  }

  async function desempacotarAudioGenerico(bruto, chave) {
    if (!bruto || !bruto.cifrado) return bruto;
    if (!chave) throw erroChaveCriptografiaAusente();
    const blob = await decifrarBlob(chave, bruto.blob, bruto.tipoOriginal);
    return { recordId: bruto.recordId, blob, createdAt: bruto.createdAt };
  }

  const STORES_CRIPTO = [
    { nome: STORE_REGISTROS, camposClaros: ['id'] },
    { nome: STORE_PLANOS, camposClaros: ['id'] },
    { nome: STORE_PERFIL, camposClaros: ['id'] },
    { nome: STORE_FEEDBACK, camposClaros: ['id'] },
    { nome: STORE_RELATORIOS, camposClaros: ['id'] },
    { nome: STORE_ACOLHIMENTO, tipo: 'caixa' },
    { nome: STORE_AUDIOS, tipo: 'audio' }
  ];

  function erroPinIndisponivel() {
    const erro = new Error('A proteção por PIN requer IndexedDB neste navegador. Os dados existentes foram preservados sem alteração.');
    erro.name = 'PinStorageUnavailableError';
    return erro;
  }

  function erroChaveCriptografiaAusente() {
    const erro = new Error('O banco local está cifrado, mas nenhuma chave foi fornecida. Nenhuma leitura ou gravação foi realizada.');
    erro.name = 'CryptoKeyRequiredError';
    return erro;
  }

  function exigirAcessoDados() {
    if (modo === 'indexeddb' && criptografiaConfigurada && !chaveAtual) throw erroChaveCriptografiaAusente();
  }

  function erroValidacaoCriptografia() {
    const erro = new Error('A chave informada não conseguiu validar todos os dados cifrados. Nenhuma reconciliação foi realizada.');
    erro.name = 'CryptoValidationError';
    return erro;
  }

  function erroEstadoCriptografiaAlterado() {
    const erro = new Error('A proteção local foi alterada em outra aba. A chave anterior foi descartada antes de qualquer reescrita.');
    erro.name = 'CryptoStateChangedError';
    return erro;
  }

  function revisaoDoMetaCriptografia(meta) {
    // Metadados criados antes da revisão por reescrita continuam válidos. A
    // primeira migração posterior lhes atribui uma revisão aleatória.
    return typeof meta?.revisao === 'string' && meta.revisao ? meta.revisao : null;
  }

  function estadoDoMetaCriptografia(meta) {
    return { ativada: Boolean(meta?.ativada), revisao: revisaoDoMetaCriptografia(meta) };
  }

  function capturarEstadoCriptografiaLocal() {
    return estadoCriptografiaConhecido
      ? { ativada: criptografiaConfigurada, revisao: revisaoCriptografiaLocal }
      : null;
  }

  function mesmoEstadoCriptografia(a, b) {
    return Boolean(a && b && a.ativada === b.ativada && a.revisao === b.revisao);
  }

  function normalizarEstadoCriptografia(valor) {
    if (!valor || typeof valor !== 'object' || typeof valor.ativada !== 'boolean') return null;
    if (valor.revisao !== null && (typeof valor.revisao !== 'string' || !valor.revisao)) return null;
    return { ativada: valor.ativada, revisao: valor.revisao };
  }

  function adotarEstadoCriptografia(meta) {
    const estado = estadoDoMetaCriptografia(meta);
    criptografiaConfigurada = estado.ativada;
    revisaoCriptografiaLocal = estado.revisao;
    estadoCriptografiaConhecido = true;
  }

  function invalidarChaveEAdotarMeta(meta) {
    limparChave();
    adotarEstadoCriptografia(meta);
  }

  async function revalidarEstadoCriptografia() {
    if (modo !== 'indexeddb') return;
    const meta = await buscarMetadado(META_CRIPTO);
    const estadoAtual = estadoDoMetaCriptografia(meta);
    const ativada = estadoAtual.ativada, revisao = estadoAtual.revisao;
    const divergiu = estadoCriptografiaConhecido
      && (ativada !== criptografiaConfigurada || revisao !== revisaoCriptografiaLocal);
    const chaveDivergiu = Boolean(chaveAtual && estadoAssociadoChaveAtual
      && !mesmoEstadoCriptografia(estadoAssociadoChaveAtual, estadoAtual));

    if (!estadoCriptografiaConhecido || divergiu || chaveDivergiu) {
      // A chave pertence exatamente à revisão que a validou. Se outra aba
      // ativou, removeu ou trocou o PIN, ela não pode ser reutilizada aqui.
      if (divergiu || chaveDivergiu || !ativada) invalidarChaveEAdotarMeta(meta);
      else adotarEstadoCriptografia(meta);
    }
    exigirAcessoDados();
  }

  async function validarEstadoParaTransicao(estadoEsperado) {
    const meta = await buscarMetadado(META_CRIPTO);
    const estadoAtual = estadoDoMetaCriptografia(meta);
    const mudouDesdeChamada = Boolean(estadoEsperado
      && !mesmoEstadoCriptografia(estadoEsperado, estadoAtual));
    const mudouDesdeDefinicao = Boolean(chaveAtual && estadoAssociadoChaveAtual
      && !mesmoEstadoCriptografia(estadoAssociadoChaveAtual, estadoAtual));

    if (mudouDesdeChamada || mudouDesdeDefinicao) {
      invalidarChaveEAdotarMeta(meta);
      throw erroEstadoCriptografiaAlterado();
    }
    if (chaveAtual && !estadoAssociadoChaveAtual) {
      if (!chaveAguardandoAssociacao) {
        invalidarChaveEAdotarMeta(meta);
        throw erroEstadoCriptografiaAlterado();
      }
      estadoAssociadoChaveAtual = estadoAtual;
      chaveAguardandoAssociacao = false;
    }
    adotarEstadoCriptografia(meta);
    return { meta, estado: estadoAtual };
  }

  async function capturarEstadoCriptografia() {
    if (modo !== 'indexeddb') return null;
    let meta;
    try { meta = await buscarMetadado(META_CRIPTO); }
    catch (erro) {
      // No primeiro carregamento, a indisponibilidade do IDB ainda pode levar ao
      // fallback. O token opaco impede que uma leitura que volte a funcionar só
      // depois do KDF seja tratada como uma primeira ativação confiável.
      if (!configuracao) return { indisponivel: true };
      throw erro;
    }
    const estadoAtual = estadoDoMetaCriptografia(meta);
    const estadoAnterior = capturarEstadoCriptografiaLocal();
    const chaveDivergiu = Boolean(chaveAtual && estadoAssociadoChaveAtual
      && !mesmoEstadoCriptografia(estadoAssociadoChaveAtual, estadoAtual));
    if ((estadoAnterior && !mesmoEstadoCriptografia(estadoAnterior, estadoAtual)) || chaveDivergiu) {
      invalidarChaveEAdotarMeta(meta);
    } else {
      adotarEstadoCriptografia(meta);
    }
    return { ...estadoAtual };
  }

  function novaRevisaoCriptografia() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return bytesBase64(crypto.getRandomValues(new Uint8Array(16)));
  }

  async function lerStoresCriptografia() {
    const nomes = STORES_CRIPTO.map(item => item.nome);
    const tx = (await obterBanco()).transaction(nomes, 'readonly');
    const conclusao = concluirTransacao(tx);
    try {
      const listas = await Promise.all(nomes.map(nome => requisicao(tx.objectStore(nome).getAll())));
      await conclusao;
      return new Map(nomes.map((nome, indice) => [nome, listas[indice]]));
    } catch (erro) {
      try { await conclusao; } catch {}
      throw erro;
    }
  }

  async function prepararReescritaCriptografia(chaveLeitura, chaveEscrita) {
    const brutosPorStore = await lerStoresCriptografia();
    const preparados = new Map();
    for (const configuracaoStore of STORES_CRIPTO) {
      const reescritos = [];
      for (const bruto of brutosPorStore.get(configuracaoStore.nome)) {
        if (configuracaoStore.tipo === 'caixa') {
          const claro = await desempacotarCaixaGenerico(bruto, chaveLeitura);
          reescritos.push(await empacotarCaixaGenerico(claro, chaveEscrita));
        } else if (configuracaoStore.tipo === 'audio') {
          const claro = await desempacotarAudioGenerico(bruto, chaveLeitura);
          reescritos.push(await empacotarAudioGenerico(claro, chaveEscrita));
        } else {
          const claro = await desempacotarGenerico(bruto, chaveLeitura);
          reescritos.push(await empacotarGenerico(claro, configuracaoStore.camposClaros, chaveEscrita));
        }
      }
      preparados.set(configuracaoStore.nome, reescritos);
    }
    return preparados;
  }

  async function validarChaveCriptografia(brutosPorStore, chave) {
    // O marcador confirma que a migração terminou, mas a chave só é aceita
    // depois de abrir cada envelope. Isso impede que uma chave divergente
    // esconda itens indecifráveis e permita novas gravações com outra chave.
    for (const configuracaoStore of STORES_CRIPTO) {
      for (const bruto of brutosPorStore.get(configuracaoStore.nome)) {
        if (configuracaoStore.tipo === 'caixa') await desempacotarCaixaGenerico(bruto, chave);
        else if (configuracaoStore.tipo === 'audio') await desempacotarAudioGenerico(bruto, chave);
        else await desempacotarGenerico(bruto, chave);
      }
    }
  }

  async function gravarReescritaCriptografia(preparados, ativa) {
    const metaCriptografia = { key: META_CRIPTO, ativada: Boolean(ativa), consistente: true, revisao: novaRevisaoCriptografia(), atualizadoEm: new Date().toISOString() };
    const nomes = [...STORES_CRIPTO.map(item => item.nome), STORE_METADADOS];
    const tx = (await obterBanco()).transaction(nomes, 'readwrite');
    const conclusao = concluirTransacao(tx);
    try {
      for (const configuracaoStore of STORES_CRIPTO) {
        const store = tx.objectStore(configuracaoStore.nome);
        preparados.get(configuracaoStore.nome).forEach(item => store.put(item));
      }
      tx.objectStore(STORE_METADADOS).put(metaCriptografia);
      await conclusao;
      return metaCriptografia;
    } catch (erro) {
      try { tx.abort(); } catch {}
      try { await conclusao; } catch {}
      throw erro;
    }
  }

  async function reescreverArmazenamento(chaveLeitura, chaveEscrita) {
    // Toda a cifragem é preparada antes de abrir a transação de escrita. Assim,
    // WebCrypto não deixa uma transação IndexedDB inativa entre awaits e nenhuma
    // store é confirmada se qualquer item ou escrita falhar.
    const preparados = await prepararReescritaCriptografia(chaveLeitura, chaveEscrita);
    return gravarReescritaCriptografia(preparados, Boolean(chaveEscrita));
  }

  // Usado ao criar ou trocar o PIN: decifra tudo com a chave atual (se houver) e
  // regrava com `chaveNova` (ou em texto simples, se `chaveNova` for nula ao remover o PIN).
  async function migrarCriptografia(chaveNova, estadoEsperado) {
    if (modo !== 'indexeddb') {
      if (chaveNova) throw erroPinIndisponivel();
      limparChave();
      return;
    }
    const { estado } = await validarEstadoParaTransicao(estadoEsperado);
    if (estado.ativada && !chaveAtual) throw erroChaveCriptografiaAusente();
    const chaveLeitura = chaveAtual, chaveEscrita = chaveNova || null;
    const metaCriptografia = await reescreverArmazenamento(chaveLeitura, chaveEscrita);
    chaveAtual = chaveEscrita;
    estadoAssociadoChaveAtual = chaveEscrita ? estadoDoMetaCriptografia(metaCriptografia) : null;
    chaveAguardandoAssociacao = false;
    adotarEstadoCriptografia(metaCriptografia);
  }

  // Usado em desbloqueios normais: cobre dados que ainda estejam em texto simples
  // (aparelhos que já tinham PIN antes desta camada existir). Não repete o trabalho
  // depois da primeira vez, graças ao marcador em STORE_METADADOS.
  async function ativarCriptografiaInicial(estadoEsperado) {
    if (!chaveAtual) return;
    if (modo !== 'indexeddb') throw erroPinIndisponivel();
    const { meta } = await validarEstadoParaTransicao(estadoEsperado);
    if (meta?.ativada && meta?.consistente === true) {
      const brutosPorStore = await lerStoresCriptografia();
      const todosCifrados = STORES_CRIPTO.every(item => brutosPorStore.get(item.nome).every(bruto => bruto?.cifrado === true));
      if (todosCifrados) {
        await validarChaveCriptografia(brutosPorStore, chaveAtual);
        estadoAssociadoChaveAtual = estadoDoMetaCriptografia(meta);
        adotarEstadoCriptografia(meta);
        return;
      }
    }
    const metaCriptografia = await reescreverArmazenamento(chaveAtual, chaveAtual);
    estadoAssociadoChaveAtual = estadoDoMetaCriptografia(metaCriptografia);
    chaveAguardandoAssociacao = false;
    adotarEstadoCriptografia(metaCriptografia);
  }

  async function criptografiaAtiva() {
    if (modo !== 'indexeddb') return false;
    const meta = await buscarMetadado(META_CRIPTO);
    return Boolean(meta?.ativada);
  }

  async function buscarMetadado(key) {
    const tx = (await obterBanco()).transaction(STORE_METADADOS, 'readonly');
    return requisicao(tx.objectStore(STORE_METADADOS).get(key));
  }

  function chaveMetaSincronizacao(uid) { return `${PREFIXO_META_SYNC}${uid}`; }

  async function buscarEstadoSincronizacao(uid) {
    if (modo !== 'indexeddb' || typeof uid !== 'string' || !uid) return null;
    const meta = await buscarMetadado(chaveMetaSincronizacao(uid));
    return meta?.estado && typeof meta.estado === 'object' && !Array.isArray(meta.estado) ? meta.estado : null;
  }

  async function salvarEstadoSincronizacao(uid, estadoSync) {
    if (modo !== 'indexeddb' || typeof uid !== 'string' || !uid || !estadoSync || typeof estadoSync !== 'object' || Array.isArray(estadoSync)) throw new Error('Estado de sincronização inválido.');
    const tx = (await obterBanco()).transaction(STORE_METADADOS, 'readwrite');
    tx.objectStore(STORE_METADADOS).put({ key: chaveMetaSincronizacao(uid), uid, estado: estadoSync, updatedAt: new Date().toISOString() });
    await concluirTransacao(tx);
  }

  async function vincularContaSincronizacao(uid) {
    if (modo !== 'indexeddb' || typeof uid !== 'string' || !uid) return 'vinculo-local-indisponivel';
    const tx = (await obterBanco()).transaction(STORE_METADADOS, 'readwrite');
    const store = tx.objectStore(STORE_METADADOS);
    const atual = await requisicao(store.get(META_CONTA_SYNC));
    if (atual?.uid && atual.uid !== uid) { await concluirTransacao(tx); return 'conta-local-diferente'; }
    if (!atual?.uid) {
      // Migra com segurança versões que já gravavam bookkeeping durável, mas
      // ainda não possuíam um registro explícito de owner do dataset.
      const metadados = await requisicao(store.getAll());
      const contasConhecidas = [...new Set(metadados.filter(meta => typeof meta?.key === 'string' && meta.key.startsWith(PREFIXO_META_SYNC) && typeof meta.uid === 'string' && meta.uid).map(meta => meta.uid))];
      if (contasConhecidas.length && (contasConhecidas.length !== 1 || contasConhecidas[0] !== uid)) { await concluirTransacao(tx); return 'conta-local-diferente'; }
      store.put({ key: META_CONTA_SYNC, uid, createdAt: new Date().toISOString() });
    }
    await concluirTransacao(tx);
    return null;
  }

  function lerCopiaLocal() {
    const atual = JSON.parse(localStorage.getItem(configuracao.chaveAtual) || 'null');
    const origem = atual?.entries || JSON.parse(localStorage.getItem(configuracao.chaveAntiga) || '[]');
    if (!Array.isArray(origem)) throw new Error('A cópia local do diário possui formato inválido.');
    const normalizados = origem.map(configuracao.normalizarRegistro);
    if (normalizados.some(item => !item)) throw new Error('A cópia local contém registro inválido.');
    return normalizados;
  }

  function instanteRegistro(registro) {
    const instante = Date.parse(registro?.updatedAt || registro?.createdAt || '');
    return Number.isFinite(instante) ? instante : null;
  }

  function fallbackMaisRecente(registroFallback, registroIndexedDB) {
    const instanteFallback = instanteRegistro(registroFallback);
    const instanteIndexedDB = instanteRegistro(registroIndexedDB);
    return instanteFallback !== null && (instanteIndexedDB === null || instanteFallback > instanteIndexedDB);
  }

  function copiaFallbackPosteriorAoMarcador(metaMigracao) {
    try {
      const copia = JSON.parse(localStorage.getItem(configuracao.chaveAtual) || 'null');
      const instanteCopia = Date.parse(copia?.updatedAt || '');
      const instanteMarcador = Date.parse(metaMigracao?.reconciledAt || metaMigracao?.completedAt || '');
      return Number.isFinite(instanteCopia) && Number.isFinite(instanteMarcador) && instanteCopia > instanteMarcador;
    } catch { return false; }
  }

  function normalizarEstadoMarcadorFallback(valor) {
    if (!valor || typeof valor !== 'object' || typeof valor.snapshotId !== 'string' || !valor.snapshotId) return null;
    const rastreiaAlteracoes = Array.isArray(valor.idsAlterados);
    return {
      snapshotId: valor.snapshotId,
      idsExcluidos: new Set(Array.isArray(valor.idsExcluidos) ? valor.idsExcluidos.filter(id => typeof id === 'string' && id) : []),
      idsAlterados: new Set(rastreiaAlteracoes ? valor.idsAlterados.filter(id => typeof id === 'string' && id) : []),
      rastreiaAlteracoes,
      substituirTudo: valor.substituirTudo === true,
      aplicacaoIniciada: valor.aplicacaoIniciada === true
    };
  }

  function lerMarcadorFallbackSujo() {
    const valor = localStorage.getItem(CHAVE_FALLBACK_SUJO);
    if (!valor) return { sujo: false, reconciliado: false, atual: null, baseConfirmada: null, baseEmAplicacao: null };
    try {
      const estado = JSON.parse(valor);
      if (estado && typeof estado === 'object') return { sujo: estado.reconciliado !== true, reconciliado: estado.reconciliado === true, atual: normalizarEstadoMarcadorFallback(estado), baseConfirmada: normalizarEstadoMarcadorFallback(estado.baseConfirmada), baseEmAplicacao: normalizarEstadoMarcadorFallback(estado.baseEmAplicacao) };
    } catch {}
    // Marcadores das primeiras versões eram apenas uma data ISO.
    return { sujo: true, reconciliado: false, atual: null, baseConfirmada: null, baseEmAplicacao: null };
  }

  function snapshotIdFallbackAtual() {
    try {
      const copiaAtual = JSON.parse(localStorage.getItem(configuracao.chaveAtual) || 'null');
      return typeof copiaAtual?.fallbackSnapshotId === 'string' && copiaAtual.fallbackSnapshotId ? copiaAtual.fallbackSnapshotId : null;
    } catch { return null; }
  }

  function estadoMarcadorParaSnapshot(marcador, snapshotId) {
    if (!snapshotId) return null;
    return [marcador.atual, marcador.baseConfirmada, marcador.baseEmAplicacao].find(estado => estado?.snapshotId === snapshotId) || null;
  }

  function serializarEstadoMarcadorFallback(estado) {
    if (!estado) return null;
    const serializado = { snapshotId: estado.snapshotId, idsExcluidos: [...estado.idsExcluidos], substituirTudo: estado.substituirTudo };
    if (estado.rastreiaAlteracoes !== false) serializado.idsAlterados = [...(estado.idsAlterados || [])];
    if (estado.aplicacaoIniciada) serializado.aplicacaoIniciada = true;
    return serializado;
  }

  function combinarEstadosMarcadorFallback(base, atual, snapshotId) {
    if (!base) return atual;
    if (!atual || base.snapshotId === atual.snapshotId) return { ...base, snapshotId };
    const idsExcluidos = new Set(base.idsExcluidos || []), idsAlterados = new Set(base.idsAlterados || []);
    for (const id of atual.idsAlterados || []) { idsExcluidos.delete(id); idsAlterados.add(id); }
    for (const id of atual.idsExcluidos || []) { idsAlterados.delete(id); idsExcluidos.add(id); }
    return {
      snapshotId,
      idsExcluidos,
      idsAlterados,
      rastreiaAlteracoes: base.rastreiaAlteracoes && atual.rastreiaAlteracoes,
      substituirTudo: Boolean(base.substituirTudo || atual.substituirTudo),
      aplicacaoIniciada: false
    };
  }

  function atualizarMarcadorFallbackSujo({ excluirIds = [], restaurarIds = [], substituirTudo = false } = {}, snapshotId) {
    const marcador = lerMarcadorFallbackSujo(), encontrada = estadoMarcadorParaSnapshot(marcador, snapshotIdFallbackAtual());
    // Um estado cuja aplicação no IndexedDB já começou fica separado do delta
    // novo. Na próxima reconciliação, o meta transacional dirá se essa base deve
    // ser ignorada (já aplicada) ou combinada (transação anterior abortada).
    const encontradaEmAplicacao = encontrada?.aplicacaoIniciada ? encontrada : null;
    const baseEmAplicacao = encontradaEmAplicacao || marcador.baseEmAplicacao || (marcador.baseConfirmada?.aplicacaoIniciada ? marcador.baseConfirmada : null);
    const base = encontradaEmAplicacao ? null : encontrada;
    const idsExcluidos = new Set(base?.idsExcluidos || []);
    const idsAlterados = new Set(base?.idsAlterados || []);
    excluirIds.forEach(id => { if (typeof id === 'string' && id) { idsExcluidos.add(id); idsAlterados.delete(id); } });
    restaurarIds.forEach(id => { if (typeof id === 'string' && id) { idsExcluidos.delete(id); idsAlterados.add(id); } });
    const novoEstado = { snapshotId, idsExcluidos, idsAlterados, rastreiaAlteracoes: base ? base.rastreiaAlteracoes : true, substituirTudo: Boolean(base?.substituirTudo || substituirTudo), aplicacaoIniciada: false };
    localStorage.setItem(CHAVE_FALLBACK_SUJO, JSON.stringify({ schemaVersion: 4, atualizadoEm: new Date().toISOString(), ...serializarEstadoMarcadorFallback(novoEstado), baseConfirmada: serializarEstadoMarcadorFallback(base), baseEmAplicacao: serializarEstadoMarcadorFallback(baseEmAplicacao) }));
  }

  function marcarAplicacaoMarcadorFallback(snapshotId, estado) {
    if (!snapshotId || !estado || snapshotIdFallbackAtual() !== snapshotId) return false;
    const marcador = lerMarcadorFallbackSujo();
    const aplicando = { ...estado, aplicacaoIniciada: true };
    let atual = marcador.atual, baseConfirmada = marcador.baseConfirmada, baseEmAplicacao = marcador.baseEmAplicacao;
    if (atual?.snapshotId === snapshotId) {
      // O topo já é a cópia confirmada: o estado resolvido pode ser colapsado.
      atual = aplicando;baseConfirmada = null;baseEmAplicacao = null;
    } else if (baseConfirmada?.snapshotId === snapshotId) {
      // Há um topo mais novo ainda entre marker/cópia. Preserve-o e marque só a
      // última cópia confirmada, para não perder uma gravação concorrente.
      baseConfirmada = aplicando;baseEmAplicacao = null;
    } else if (baseEmAplicacao?.snapshotId === snapshotId) {
      baseEmAplicacao = aplicando;
    } else return false;
    localStorage.setItem(CHAVE_FALLBACK_SUJO, JSON.stringify({ schemaVersion: 4, atualizadoEm: new Date().toISOString(), ...serializarEstadoMarcadorFallback(atual), baseConfirmada: serializarEstadoMarcadorFallback(baseConfirmada), baseEmAplicacao: serializarEstadoMarcadorFallback(baseEmAplicacao) }));
    return true;
  }

  function finalizarMarcadorFallback(snapshotId) {
    try {
      if (!snapshotId) return localStorage.removeItem(CHAVE_FALLBACK_SUJO);
      if (snapshotIdFallbackAtual() !== snapshotId) return;
      const marcador = lerMarcadorFallbackSujo();
      if (marcador.atual?.snapshotId !== snapshotId) return;
      localStorage.setItem(CHAVE_FALLBACK_SUJO, JSON.stringify({ schemaVersion: 4, atualizadoEm: new Date().toISOString(), reconciliado: true, snapshotId, idsExcluidos: [], idsAlterados: [], substituirTudo: false, baseConfirmada: null, baseEmAplicacao: null }));
    } catch (erro) { console.error('Marcador da cópia de compatibilidade não pôde ser finalizado:', erro?.name || 'Erro'); }
  }

  async function apagarCopiasCompatibilidade() {
    const marcador = lerMarcadorFallbackSujo();
    if (marcador.sujo) {
      const erro = new Error('Há alterações da cópia de compatibilidade aguardando reconciliação. Nenhuma cópia foi removida.');
      erro.name = 'FallbackPendingChangesError';
      throw erro;
    }
    localStorage.removeItem(configuracao.chaveAtual);
    localStorage.removeItem(configuracao.chaveAntiga);
    localStorage.removeItem(CHAVE_FALLBACK_SUJO);
  }

  // Importação inicial e reconciliação conservadora do modo de compatibilidade.
  // Ausência no fallback nunca apaga o IndexedDB: só IDs novos ou versões
  // inequivocamente mais recentes retornam ao banco.
  async function migrarLocalStorage() {
    const metaMigracao = await buscarMetadado(META_MIGRACAO);
    const marcadorFallback = lerMarcadorFallbackSujo();
    const snapshotIdAtual = snapshotIdFallbackAtual();
    if (metaMigracao && snapshotIdAtual && metaMigracao.reconciledFallbackSnapshotId === snapshotIdAtual) {
      finalizarMarcadorFallback(snapshotIdAtual);
      return { executada: false, quantidade: 0 };
    }
    // Exclusões e substituições só são aplicadas quando o marcador aponta para
    // a mesma cópia que será reconciliada. Marcadores legados ou interrompidos
    // continuam provocando uma mesclagem conservadora, nunca uma limpeza.
    const estadoDoSnapshot = estadoMarcadorParaSnapshot(marcadorFallback, snapshotIdAtual);
    const baseEmAplicacao = marcadorFallback.baseEmAplicacao || (marcadorFallback.baseConfirmada?.aplicacaoIniciada ? marcadorFallback.baseConfirmada : null);
    const baseAindaNaoConfirmada = baseEmAplicacao && metaMigracao?.reconciledFallbackSnapshotId !== baseEmAplicacao.snapshotId;
    // Se uma transação anterior começou mas não deixou o ack no mesmo commit do
    // IndexedDB, o meta decide: base já confirmada é ignorada; base não confirmada
    // é combinada com o delta atual para não perder nem repetir operações.
    const estadoFallback = baseAindaNaoConfirmada ? combinarEstadosMarcadorFallback(baseEmAplicacao, estadoDoSnapshot, snapshotIdAtual) : estadoDoSnapshot;
    const marcadorDestrutivoConfirmado = Boolean(estadoFallback);
    const substituirTudoConfirmado = Boolean(estadoFallback?.substituirTudo);
    // Também recupera edições feitas por uma versão anterior, que ainda não
    // escrevia o marcador dirty, comparando a data da cópia com a migração.
    const fallbackSujo = marcadorFallback.sujo || Boolean(metaMigracao && copiaFallbackPosteriorAoMarcador(metaMigracao));
    if (metaMigracao && !fallbackSujo) return { executada: false, quantidade: 0 };
    const antigos = lerCopiaLocal();
    // O marcador passa para uma fase ambígua antes do commit. Se o processo cair,
    // uma próxima cópia carrega essa base separadamente e o meta do IndexedDB
    // decide se ela deve ser combinada ou ignorada.
    if (estadoFallback && !marcarAplicacaoMarcadorFallback(snapshotIdAtual, estadoFallback)) {
      const erro = new Error('A cópia de compatibilidade mudou durante a reconciliação. Nenhuma alteração foi aplicada.');
      erro.name = 'FallbackConcurrentMutationError';
      throw erro;
    }

    if (metaMigracao) {
      const txLeitura = (await obterBanco()).transaction(STORE_REGISTROS, 'readonly');
      const brutos = await requisicao(txLeitura.objectStore(STORE_REGISTROS).getAll());
      await concluirTransacao(txLeitura);
      const atuais = new Map();
      for (const bruto of brutos) {
        const claro = configuracao.normalizarRegistro(await desempacotarGenerico(bruto, chaveAtual));
        if (!claro) throw new Error('O IndexedDB contém registro inválido durante a reconciliação.');
        atuais.set(claro.id, claro);
      }
      const selecionados = substituirTudoConfirmado ? antigos : antigos.filter(registro => {
        // Em snapshots com journal preciso, somente IDs realmente gravados no
        // fallback retornam ao IndexedDB. Itens intocados podem ser uma cópia
        // antiga e não devem ressuscitar após uma exclusão ou substituição.
        if (estadoFallback?.rastreiaAlteracoes && !estadoFallback.idsAlterados.has(registro.id)) return false;
        return !atuais.has(registro.id) || fallbackMaisRecente(registro, atuais.get(registro.id));
      });
      const idsNoFallback = new Set(antigos.map(registro => registro.id));
      const idsExcluidos = marcadorDestrutivoConfirmado && !substituirTudoConfirmado ? [...estadoFallback.idsExcluidos].filter(id => !idsNoFallback.has(id)) : [];
      const preparados = [];
      for (const registro of selecionados) preparados.push(await empacotarGenerico(registro, ['id'], chaveAtual));

      const tx = (await obterBanco()).transaction([STORE_REGISTROS, STORE_AUDIOS, STORE_METADADOS], 'readwrite');
      const store = tx.objectStore(STORE_REGISTROS);
      if (substituirTudoConfirmado) { store.clear(); tx.objectStore(STORE_AUDIOS).clear(); }
      preparados.forEach(registro => store.put(registro));
      idsExcluidos.forEach(id => { store.delete(id); tx.objectStore(STORE_AUDIOS).delete(id); });
      tx.objectStore(STORE_METADADOS).put({ ...metaMigracao, key: META_MIGRACAO, reconciledAt: new Date().toISOString(), reconciledFallbackSnapshotId: snapshotIdAtual, fallbackSourceCount: antigos.length, schemaVersion: VERSAO_BANCO });
      await concluirTransacao(tx);
      // O marcador só vira confirmação neutra depois do commit conjunto.
      finalizarMarcadorFallback(snapshotIdAtual);
      return { executada: true, quantidade: selecionados.length, excluidos: idsExcluidos.length, reconciliada: true, substituida: substituirTudoConfirmado };
    }

    const tx = (await obterBanco()).transaction([STORE_REGISTROS, STORE_METADADOS], 'readwrite');
    const store = tx.objectStore(STORE_REGISTROS);
    const meta = tx.objectStore(STORE_METADADOS);
    const idsExistentes = new Set(await requisicao(store.getAllKeys()));
    antigos.forEach(registro => { if (!idsExistentes.has(registro.id)) store.add(registro); });
    const idsDepois = new Set(await requisicao(store.getAllKeys()));
    const preservados = antigos.every(registro => idsDepois.has(registro.id));
    if (!preservados) {
      tx.abort();
      throw new Error('A conferência dos identificadores da migração falhou.');
    }
    meta.put({ key: META_MIGRACAO, completedAt: new Date().toISOString(), reconciledFallbackSnapshotId: snapshotIdAtual, sourceCount: antigos.length, schemaVersion: VERSAO_BANCO });
    await concluirTransacao(tx);
    if (fallbackSujo) finalizarMarcadorFallback(snapshotIdAtual);
    return { executada: true, quantidade: antigos.length };
  }

  async function buscarTodosIndexedDB() {
    exigirAcessoDados();
    const tx = (await obterBanco()).transaction(STORE_REGISTROS, 'readonly');
    const lista = await requisicao(tx.objectStore(STORE_REGISTROS).getAll());
    const claros = [];
    for (const bruto of lista) claros.push(await desempacotarGenerico(bruto, chaveAtual));
    return claros.map(configuracao.normalizarRegistro).filter(Boolean).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  function salvarFallback(lista, alteracao = {}) {
    // O mesmo identificador liga o marcador à cópia completa. Se o navegador
    // encerrar ou ficar sem espaço entre as duas gravações, a reconciliação
    // detecta a divergência e ignora exclusões/substituições destrutivas.
    const snapshotId = `${new Date().toISOString()}-${Math.random().toString(36).slice(2)}`;
    atualizarMarcadorFallbackSujo(alteracao, snapshotId);
    localStorage.setItem(configuracao.chaveAtual, JSON.stringify({ version: configuracao.versaoBackup, updatedAt: new Date().toISOString(), fallbackSnapshotId: snapshotId, entries: lista }));
  }

  async function inicializar(opcoes) {
    configuracao = opcoes;
    const estadoCriptografiaAnterior = { conhecido: estadoCriptografiaConhecido, ativada: criptografiaConfigurada, revisao: revisaoCriptografiaLocal };
    criptografiaConfigurada = false;
    revisaoCriptografiaLocal = null;
    estadoCriptografiaConhecido = false;
    try {
      await abrirBanco();
      modo = 'indexeddb';
      const metaCriptografia = await buscarMetadado(META_CRIPTO);
      const ativadaAgora = Boolean(metaCriptografia?.ativada), revisaoAgora = revisaoDoMetaCriptografia(metaCriptografia);
      if (estadoCriptografiaAnterior.conhecido && (estadoCriptografiaAnterior.ativada !== ativadaAgora || estadoCriptografiaAnterior.revisao !== revisaoAgora)) limparChave();
      adotarEstadoCriptografia(metaCriptografia);
      if (metaCriptografia?.ativada) {
        if (!chaveAtual) throw erroChaveCriptografiaAusente();
        try { await ativarCriptografiaInicial(); }
        catch (erro) {
          if (erro?.name === 'CryptoKeyRequiredError') throw erro;
          throw erroValidacaoCriptografia();
        }
      }
      const migracao = await migrarLocalStorage();
      if (chaveAtual && !metaCriptografia?.ativada) await ativarCriptografiaInicial();
      return { registros: await buscarTodosIndexedDB(), modo, migracao };
    } catch (erro) {
      if (erro?.name === 'CryptoKeyRequiredError' || erro?.name === 'CryptoValidationError') throw erro;
      modo = 'localStorage';
      console.error('Armazenamento local avançado indisponível:', erro?.name || 'Erro', erro?.message || 'sem detalhes');
      let registros = [];
      try { registros = lerCopiaLocal(); } catch (falha) { console.error('Cópia local indisponível:', falha?.name || 'Erro'); }
      return { registros, modo, migracao: { executada: false, quantidade: 0 }, erro };
    }
  }

  async function buscarTodos() {
    return modo === 'indexeddb' ? buscarTodosIndexedDB() : lerCopiaLocal();
  }

  async function buscarPorId(id) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') return (await buscarTodos()).find(item => item.id === id) || null;
    const tx = (await obterBanco()).transaction(STORE_REGISTROS, 'readonly');
    const bruto = await requisicao(tx.objectStore(STORE_REGISTROS).get(id));
    return desempacotarGenerico(bruto, chaveAtual);
  }

  async function salvar(registro) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') {
      const lista = await buscarTodos();
      const indice = lista.findIndex(item => item.id === registro.id);
      if (indice >= 0) lista[indice] = registro; else lista.push(registro);
      salvarFallback(lista, { restaurarIds: [registro.id] });
      return;
    }
    const paraGravar = await empacotarGenerico(registro, ['id'], chaveAtual);
    const tx = (await obterBanco()).transaction(STORE_REGISTROS, 'readwrite');
    tx.objectStore(STORE_REGISTROS).put(paraGravar);
    await concluirTransacao(tx);
  }

  async function excluir(id) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') return salvarFallback((await buscarTodos()).filter(item => item.id !== id), { excluirIds: [id] });
    const tx = (await obterBanco()).transaction([STORE_REGISTROS, STORE_AUDIOS], 'readwrite');
    tx.objectStore(STORE_REGISTROS).delete(id);
    tx.objectStore(STORE_AUDIOS).delete(id);
    await concluirTransacao(tx);
  }

  async function importar(lista, substituir = false) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') {
      const anteriores = await buscarTodos();
      const atuais = substituir ? [] : anteriores;
      const mesclados = new Map(atuais.map(item => [item.id, item]));
      const idsAdicionados = [];
      lista.forEach(item => { if (substituir || !mesclados.has(item.id)) { mesclados.set(item.id, item); idsAdicionados.push(item.id); } });
      const idsRecebidos = new Set(lista.map(item => item.id));
      salvarFallback([...mesclados.values()], { excluirIds: substituir ? anteriores.map(item => item.id).filter(id => !idsRecebidos.has(id)) : [], restaurarIds: idsAdicionados, substituirTudo: substituir });
      return;
    }
    const paraGravar = [];
    for (const item of lista) paraGravar.push(await empacotarGenerico(item, ['id'], chaveAtual));
    const tx = (await obterBanco()).transaction(substituir ? [STORE_REGISTROS, STORE_AUDIOS] : [STORE_REGISTROS], 'readwrite');
    const store = tx.objectStore(STORE_REGISTROS);
    const idsExistentes = substituir ? new Set() : new Set(await requisicao(store.getAllKeys()));
    if (substituir) {
      store.clear();
      // O backup JSON não contém blobs. Ao substituir explicitamente os registros,
      // removemos os áudios locais para impedir órfãos ou associação a outra versão
      // de um registro que reutilize o mesmo ID.
      tx.objectStore(STORE_AUDIOS).clear();
    }
    paraGravar.forEach(item => { if (substituir || !idsExistentes.has(item.id)) store.put(item); });
    await concluirTransacao(tx);
  }

  async function importarBackup(dados, substituir = false) {
    exigirAcessoDados();
    const registros = Array.isArray(dados?.registros) ? dados.registros : [];
    const temPlano = Boolean(dados?.plano);
    const temCaixa = Boolean(dados?.caixa);
    if (modo !== 'indexeddb') {
      if (temPlano || temCaixa) {
        const erro = new Error('O plano e a caixa do backup requerem IndexedDB; nada foi restaurado.');
        erro.name = 'BackupStorageUnavailableError';
        throw erro;
      }
      return importar(registros, substituir);
    }

    const registrosPreparados = [];
    for (const item of registros) registrosPreparados.push(await empacotarGenerico(item, ['id'], chaveAtual));
    const planoPreparado = temPlano ? await empacotarGenerico({ ...dados.plano, id: 'plano-pessoal' }, ['id'], chaveAtual) : null;
    const caixaPreparada = temCaixa ? await empacotarCaixaGenerico({ ...dados.caixa, id: 'minha-caixa' }, chaveAtual) : null;
    const nomes = new Set([STORE_REGISTROS]);
    if (substituir) nomes.add(STORE_AUDIOS);
    if (planoPreparado) nomes.add(STORE_PLANOS);
    if (caixaPreparada) nomes.add(STORE_ACOLHIMENTO);
    const tx = (await obterBanco()).transaction([...nomes], 'readwrite');
    const conclusao = concluirTransacao(tx);
    try {
      const store = tx.objectStore(STORE_REGISTROS);
      const idsExistentes = substituir ? new Set() : new Set(await requisicao(store.getAllKeys()));
      if (substituir) { store.clear(); tx.objectStore(STORE_AUDIOS).clear(); }
      registrosPreparados.forEach(item => { if (substituir || !idsExistentes.has(item.id)) store.put(item); });
      if (planoPreparado) tx.objectStore(STORE_PLANOS).put(planoPreparado);
      if (caixaPreparada) tx.objectStore(STORE_ACOLHIMENTO).put(caixaPreparada);
      await conclusao;
    } catch (erro) {
      try { tx.abort(); } catch {}
      try { await conclusao; } catch {}
      throw erro;
    }
  }

  async function buscarPlanoSeguranca() {
    exigirAcessoDados();
    if (modo !== 'indexeddb') return null;
    const tx = (await obterBanco()).transaction(STORE_PLANOS, 'readonly');
    const bruto = await requisicao(tx.objectStore(STORE_PLANOS).get('plano-pessoal'));
    return desempacotarGenerico(bruto, chaveAtual);
  }

  async function salvarPlanoSeguranca(plano) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') throw new Error('O plano pessoal requer IndexedDB neste navegador.');
    const paraGravar = await empacotarGenerico({ ...plano, id: 'plano-pessoal' }, ['id'], chaveAtual);
    const tx = (await obterBanco()).transaction(STORE_PLANOS, 'readwrite');
    tx.objectStore(STORE_PLANOS).put(paraGravar);
    await concluirTransacao(tx);
  }

  async function excluirPlanoSeguranca() {
    exigirAcessoDados();
    if (modo !== 'indexeddb') return;
    const tx = (await obterBanco()).transaction(STORE_PLANOS, 'readwrite');
    tx.objectStore(STORE_PLANOS).delete('plano-pessoal');
    await concluirTransacao(tx);
  }

  async function buscarCaixaAcolhimento() {
    exigirAcessoDados();
    if (modo !== 'indexeddb') return null;
    const tx = (await obterBanco()).transaction(STORE_ACOLHIMENTO, 'readonly');
    const bruto = await requisicao(tx.objectStore(STORE_ACOLHIMENTO).get('minha-caixa'));
    return desempacotarCaixaGenerico(bruto, chaveAtual);
  }
  async function salvarCaixaAcolhimento(caixa) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') throw new Error('IndexedDB indisponível.');
    const paraGravar = await empacotarCaixaGenerico({ ...caixa, id: 'minha-caixa' }, chaveAtual);
    const tx = (await obterBanco()).transaction(STORE_ACOLHIMENTO, 'readwrite');
    tx.objectStore(STORE_ACOLHIMENTO).put(paraGravar);
    await concluirTransacao(tx);
  }
  async function excluirCaixaAcolhimento() { exigirAcessoDados(); if (modo !== 'indexeddb') return; const tx = (await obterBanco()).transaction(STORE_ACOLHIMENTO, 'readwrite'); tx.objectStore(STORE_ACOLHIMENTO).delete('minha-caixa'); await concluirTransacao(tx); }

  async function buscarAudioDiario(recordId) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') return null;
    const tx = (await obterBanco()).transaction(STORE_AUDIOS, 'readonly');
    const bruto = await requisicao(tx.objectStore(STORE_AUDIOS).get(recordId));
    return desempacotarAudioGenerico(bruto, chaveAtual);
  }
  async function salvarAudioDiario(recordId, blob) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') throw new Error('IndexedDB indisponível.');
    validarAudioDiario(blob);
    const chaveOperacao = chaveAtual;
    const paraGravar = await empacotarAudioGenerico({ recordId, blob, createdAt: new Date().toISOString() }, chaveOperacao);
    const tx = (await obterBanco()).transaction(STORE_AUDIOS, 'readwrite');
    tx.objectStore(STORE_AUDIOS).put(paraGravar);
    await concluirTransacao(tx);
  }
  async function excluirAudioDiario(recordId) { exigirAcessoDados(); if (modo !== 'indexeddb') return; const tx = (await obterBanco()).transaction(STORE_AUDIOS, 'readwrite'); tx.objectStore(STORE_AUDIOS).delete(recordId); await concluirTransacao(tx); }

  async function salvarRegistroComAudio(registro, alteracao = { acao: 'manter' }) {
    exigirAcessoDados();
    const acao = alteracao?.acao || 'manter';
    if (!['manter', 'substituir', 'remover'].includes(acao)) throw new Error('Alteração de áudio inválida.');
    if (modo !== 'indexeddb') {
      if (acao === 'substituir') {
        const erro = new Error('Este navegador não oferece armazenamento local adequado para áudio.');
        erro.name = 'AudioStorageUnavailableError';
        throw erro;
      }
      await salvar(registro);
      return;
    }
    // Uma mesma operação precisa usar a mesma chave nos dois envelopes, mesmo
    // se a tela for bloqueada enquanto a cifragem assíncrona está em andamento.
    const chaveOperacao = chaveAtual;
    const registroPreparado = await empacotarGenerico(registro, ['id'], chaveOperacao);
    let audioPreparado = null;
    if (acao === 'substituir') {
      validarAudioDiario(alteracao.blob);
      audioPreparado = await empacotarAudioGenerico({ recordId: registro.id, blob: alteracao.blob, createdAt: new Date().toISOString() }, chaveOperacao);
    }
    const tx = (await obterBanco()).transaction([STORE_REGISTROS, STORE_AUDIOS], 'readwrite');
    tx.objectStore(STORE_REGISTROS).put(registroPreparado);
    if (acao === 'substituir') tx.objectStore(STORE_AUDIOS).put(audioPreparado);
    if (acao === 'remover') tx.objectStore(STORE_AUDIOS).delete(registro.id);
    await concluirTransacao(tx);
  }

  async function buscarPerfilAcolhimento() {
    exigirAcessoDados();
    if (modo !== 'indexeddb') return null;
    const tx = (await obterBanco()).transaction(STORE_PERFIL, 'readonly');
    const bruto = await requisicao(tx.objectStore(STORE_PERFIL).get('meu-perfil'));
    return desempacotarGenerico(bruto, chaveAtual);
  }
  async function salvarPerfilAcolhimento(perfil) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') throw new Error('IndexedDB indisponível.');
    const paraGravar = await empacotarGenerico({ ...perfil, id: 'meu-perfil' }, ['id'], chaveAtual);
    const tx = (await obterBanco()).transaction(STORE_PERFIL, 'readwrite');
    tx.objectStore(STORE_PERFIL).put(paraGravar);
    await concluirTransacao(tx);
  }
  async function excluirPerfilAcolhimento() { exigirAcessoDados(); if (modo !== 'indexeddb') return; const tx = (await obterBanco()).transaction(STORE_PERFIL, 'readwrite'); tx.objectStore(STORE_PERFIL).delete('meu-perfil'); await concluirTransacao(tx); }

  async function buscarFeedbackApoio() {
    exigirAcessoDados();
    if (modo !== 'indexeddb') return [];
    const tx = (await obterBanco()).transaction(STORE_FEEDBACK, 'readonly');
    const lista = await requisicao(tx.objectStore(STORE_FEEDBACK).getAll());
    const claros = [];
    for (const bruto of lista) claros.push(await desempacotarGenerico(bruto, chaveAtual));
    return claros;
  }
  async function salvarFeedbackApoio(item) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') return;
    const paraGravar = await empacotarGenerico(item, ['id'], chaveAtual);
    const tx = (await obterBanco()).transaction(STORE_FEEDBACK, 'readwrite');
    tx.objectStore(STORE_FEEDBACK).put(paraGravar);
    await concluirTransacao(tx);
  }

  async function salvarRelatorio(item) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') throw new Error('IndexedDB indisponível.');
    const paraGravar = await empacotarGenerico(item, ['id'], chaveAtual);
    const tx = (await obterBanco()).transaction(STORE_RELATORIOS, 'readwrite');
    tx.objectStore(STORE_RELATORIOS).put(paraGravar);
    await concluirTransacao(tx);
  }

  async function buscarRelatorios() {
    exigirAcessoDados();
    if (modo !== 'indexeddb') return [];
    const tx = (await obterBanco()).transaction(STORE_RELATORIOS, 'readonly');
    const lista = await requisicao(tx.objectStore(STORE_RELATORIOS).getAll());
    const claros = [];
    for (const bruto of lista) claros.push(await desempacotarGenerico(bruto, chaveAtual));
    return claros;
  }

  function assinaturaSincronizacao(item) { return item ? (item.updatedAt || item.createdAt || null) : null; }

  // A mídia da caixa não participa da sincronização. A identidade abaixo
  // representa somente a parte textual que pode ter motivado a decisão do sync.
  // Em itens cifrados, `iv` + `dados` identificam exatamente esse texto sem
  // precisar descriptografá-lo dentro de uma transação IndexedDB.
  function identidadeBrutaSincronizacao(colecao, bruto) {
    if (!bruto) return null;
    if (bruto.cifrado) return JSON.stringify([bruto.id, true, bruto.iv, bruto.dados]);
    if (colecao === 'caixaAcolhimento') {
      const { photo, photoTipo, audio, audioTipo, ...texto } = bruto;
      return JSON.stringify(texto);
    }
    return JSON.stringify(bruto);
  }

  function assinaturaBrutaSincronizacao(colecao, bruto) {
    if (!bruto) return null;
    if (colecao !== 'caixaAcolhimento') return assinaturaSincronizacao(bruto);
    const texto = semMidiaCaixa(bruto);
    return ['mensagem', 'funciona', 'lembranca', 'exercicio'].some(campo => texto[campo])
      ? assinaturaSincronizacao(texto)
      : null;
  }

  function semMidiaCaixa(caixa) {
    if (!caixa) return caixa;
    const { photo, photoTipo, audio, audioTipo, ...texto } = caixa;
    return texto;
  }

  // Usa a mídia da leitura feita dentro da transação. Isso preserva até uma
  // troca de foto/áudio ocorrida entre a leitura inicial e o commit do sync.
  function preservarMidiaCaixaBruta(preparado, atualBruto) {
    const resultado = { ...preparado };
    for (const campo of ['photo', 'photoTipo', 'audio', 'audioTipo']) {
      if (Object.prototype.hasOwnProperty.call(atualBruto || {}, campo)) resultado[campo] = atualBruto[campo];
      else delete resultado[campo];
    }
    return resultado;
  }

  // Confere a versão que o motor de sync leu e aplica a mutação junto com seu
  // bookkeeping na mesma transação. Assim, uma edição enfileirada enquanto o
  // Firestore respondia não pode ser apagada por uma decisão baseada em snapshot
  // antigo, nem a exclusão fica confirmada sem o marcador que evita seu replay.
  async function aplicarMutacaoSincronizacao({ uid, colecao, id, assinaturaEsperada = null, acao, item = null, estadoSync }) {
    exigirAcessoDados();
    if (modo !== 'indexeddb') throw new Error('A sincronização requer IndexedDB.');
    if (!['salvar', 'excluir'].includes(acao)) throw new Error('Mutação de sincronização inválida.');

    let nomeStore = null;
    if (colecao === 'registros') nomeStore = STORE_REGISTROS;
    else if (colecao === 'feedbackApoio') nomeStore = STORE_FEEDBACK;
    else if (colecao === 'relatoriosSalvos') nomeStore = STORE_RELATORIOS;
    else if (colecao === 'planoSeguranca') nomeStore = STORE_PLANOS;
    else if (colecao === 'perfilAcolhimento') nomeStore = STORE_PERFIL;
    else if (colecao === 'caixaAcolhimento') nomeStore = STORE_ACOLHIMENTO;
    else throw new Error('Coleção de sincronização inválida.');

    // Descriptografar antes da readwrite evita que o IndexedDB a confirme
    // automaticamente enquanto WebCrypto resolve sua Promise. A segunda leitura,
    // já na readwrite, revalida atomicamente esta mesma versão bruta.
    const txLeitura = (await obterBanco()).transaction(nomeStore, 'readonly');
    const brutoInicial = await requisicao(txLeitura.objectStore(nomeStore).get(id));
    const atualCompleto = colecao === 'caixaAcolhimento'
      ? await desempacotarCaixaGenerico(brutoInicial, chaveAtual)
      : await desempacotarGenerico(brutoInicial, chaveAtual);
    let atual = atualCompleto;
    if (colecao === 'caixaAcolhimento' && atualCompleto) {
      const texto = semMidiaCaixa(atualCompleto);
      atual = ['mensagem', 'funciona', 'lembranca', 'exercicio'].some(campo => texto[campo]) ? texto : null;
    }

    if (assinaturaSincronizacao(atual) !== assinaturaEsperada) return { aplicada: false, motivo: 'dados-locais-alterados' };

    let preparado = null;
    if (acao === 'salvar') {
      if (!item || item.id !== id) throw new Error('Item de sincronização inválido.');
      if (colecao === 'caixaAcolhimento') preparado = await empacotarCaixaGenerico({ ...(semMidiaCaixa(atualCompleto) || { id: 'minha-caixa' }), ...semMidiaCaixa(item), id: 'minha-caixa' }, chaveAtual);
      else preparado = await empacotarGenerico({ ...item, id }, ['id'], chaveAtual);
    } else if (colecao === 'caixaAcolhimento') {
      if (!atualCompleto) return { aplicada: false, motivo: 'dados-locais-alterados' };
      preparado = await empacotarCaixaGenerico({ ...semMidiaCaixa(atualCompleto), mensagem: '', funciona: '', lembranca: '', exercicio: '', updatedAt: new Date().toISOString(), id: 'minha-caixa' }, chaveAtual);
    }

    const stores = [nomeStore, STORE_METADADOS];
    if (colecao === 'registros' && acao === 'excluir') stores.push(STORE_AUDIOS);
    const tx = (await obterBanco()).transaction(stores, 'readwrite');
    const store = tx.objectStore(nomeStore);
    const conclusao = concluirTransacao(tx);
    try {
      const brutoConfirmado = await requisicao(store.get(id));
      const identidadeInicial = identidadeBrutaSincronizacao(colecao, brutoInicial);
      const identidadeConfirmada = identidadeBrutaSincronizacao(colecao, brutoConfirmado);
      const assinaturaConfirmada = brutoConfirmado?.cifrado ? assinaturaEsperada : assinaturaBrutaSincronizacao(colecao, brutoConfirmado);
      if (identidadeConfirmada !== identidadeInicial || assinaturaConfirmada !== assinaturaEsperada) {
        await conclusao;
        return { aplicada: false, motivo: 'dados-locais-alterados' };
      }

      if (colecao === 'caixaAcolhimento' && preparado) preparado = preservarMidiaCaixaBruta(preparado, brutoConfirmado);
      if (acao === 'salvar' || colecao === 'caixaAcolhimento') store.put(preparado);
      else store.delete(id);
      if (colecao === 'registros' && acao === 'excluir') tx.objectStore(STORE_AUDIOS).delete(id);
      tx.objectStore(STORE_METADADOS).put({ key: chaveMetaSincronizacao(uid), uid, estado: estadoSync, updatedAt: new Date().toISOString() });
      await conclusao;
      return { aplicada: true };
    } catch (erro) {
      // Exceções síncronas de put/delete (por exemplo DataCloneError) não
      // garantem abort automático; sem isto, a primeira escrita poderia confirmar
      // sem o bookkeeping que impede seu replay.
      try { tx.abort(); } catch {}
      try { await conclusao; } catch {}
      throw erro;
    }
  }

  return {
    inicializar:operacaoCritica(inicializar), buscarTodos:operacaoCriticaDados(buscarTodos), buscarPorId:operacaoCriticaDados(buscarPorId), salvar:operacaoCriticaDados(salvar), excluir:operacaoCriticaDados(excluir), importar:operacaoCriticaDados(importar), importarBackup:operacaoCriticaDados(importarBackup), apagarCopiasCompatibilidade:operacaoCriticaDados(apagarCopiasCompatibilidade), buscarMetadado:operacaoCritica(buscarMetadado),
    buscarPlanoSeguranca:operacaoCriticaDados(buscarPlanoSeguranca), salvarPlanoSeguranca:operacaoCriticaDados(salvarPlanoSeguranca), excluirPlanoSeguranca:operacaoCriticaDados(excluirPlanoSeguranca),
    buscarCaixaAcolhimento:operacaoCriticaDados(buscarCaixaAcolhimento), salvarCaixaAcolhimento:operacaoCriticaDados(salvarCaixaAcolhimento), excluirCaixaAcolhimento:operacaoCriticaDados(excluirCaixaAcolhimento),
    buscarAudioDiario:operacaoCriticaDados(buscarAudioDiario), salvarRegistroComAudio:operacaoCriticaDados(salvarRegistroComAudio),
    buscarPerfilAcolhimento:operacaoCriticaDados(buscarPerfilAcolhimento), salvarPerfilAcolhimento:operacaoCriticaDados(salvarPerfilAcolhimento), excluirPerfilAcolhimento:operacaoCriticaDados(excluirPerfilAcolhimento),
    buscarFeedbackApoio:operacaoCriticaDados(buscarFeedbackApoio), salvarFeedbackApoio:operacaoCriticaDados(salvarFeedbackApoio), salvarRelatorio:operacaoCriticaDados(salvarRelatorio), buscarRelatorios:operacaoCriticaDados(buscarRelatorios),
    buscarEstadoSincronizacao:operacaoCriticaDados(buscarEstadoSincronizacao), salvarEstadoSincronizacao:operacaoCriticaDados(salvarEstadoSincronizacao), vincularContaSincronizacao:operacaoCriticaDados(vincularContaSincronizacao), aplicarMutacaoSincronizacao:operacaoCriticaDados(aplicarMutacaoSincronizacao),
    definirChave:operacaoCritica(definirChave), limparChave:operacaoCritica(limparChave), temChave, capturarEstadoCriptografia:operacaoCritica(capturarEstadoCriptografia), migrarCriptografia:operacaoCriticaTransicaoCriptografia(migrarCriptografia), ativarCriptografiaInicial:operacaoCriticaTransicaoCriptografia(ativarCriptografiaInicial), criptografiaAtiva:operacaoCritica(criptografiaAtiva),
    cifrarObjeto, decifrarObjeto,
    informacoes: () => ({ nome: NOME_BANCO, versao: VERSAO_BANCO, stores: [STORE_REGISTROS, STORE_METADADOS, STORE_PLANOS, STORE_ACOLHIMENTO, STORE_AUDIOS, STORE_PERFIL, STORE_FEEDBACK, STORE_RELATORIOS], modo, cifrado: criptografiaConfigurada, desbloqueado: !criptografiaConfigurada || chaveAtual !== null })
  };
})();
