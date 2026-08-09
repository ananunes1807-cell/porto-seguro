'use strict';
const CHAVE = 'portoSeguro.diario.v2', CHAVE_ANTIGA = 'portoSeguro.diario.v1', CHAVE_CONTATO = 'portoSeguro.contato.v1', CHAVE_PIN = 'portoSeguro.pin.v1', VERSAO = 2;
const $ = (s, raiz = document) => raiz.querySelector(s), $$ = (s, raiz = document) => [...raiz.querySelectorAll(s)];
const armazenamento = window.PortoSeguroStorage;
const emocoes = window.PortoSeguroEmotions;
const audioLocal = window.PortoSeguroAudio;
const estado = { registros: [], selecionadosRelatorio: new Set(), planoSeguranca: null, caixaAcolhimento: null, perfil: null, feedbackApoio: [], mensagensRecentes: [], sugestoesEmocoesFormulario: [], deslocamentoSugestoes: 0, relatorioAtual: null, dadosRelatorioAtual: null, backup: null, armazenamentoPronto: false, bancoInicializado: false, modoArmazenamento: null, migracaoInicial: null, hashInicialPendente: null, audioPendente: null, audioUrl: null, audioDuracao: null, audioOriginalExiste: false, audioOriginalDuracao: null, audioCarregando: false, audioErroCarregamento: false, audioRetryRegistroId: null, audioRetryAssinatura: null, audioRetryAcao: null, removerAudio: false, controladorAudio: null, tokenAudioEdicao: 0, urlsAudioRegistros: new Set(), urlAudioCaixa: null, playerAtivo: null, respiracao: { ativa: false, pausada: false, ciclo: 0, fase: 'inspirar', restante: 4, timer: null }, ultimoFoco: null };
const CAMPOS_PLANO = ['sinais', 'gatilhos', 'ajuda', 'piora', 'lugares', 'contatos', 'profissionais', 'passos'];
let timerBloqueio;
let timerBloqueioPin;
const CHAVE_BACKUP_RECENTE='portoSeguro.backupRecente.v1';
const CHAVE_TENTATIVAS_PIN='portoSeguro.tentativasPin.v1', LIMITE_TENTATIVAS_PIN=3;
const NOME_BLOQUEIO_PIN_ENTRE_ABAS='portoSeguro.pin.v1';
const ITERACOES_PIN=600000, ITERACOES_PIN_LEGADO=150000;
let operacaoCriptoEmAndamento=false;
let bloqueioAtivo=false;
let geracaoCarregamentoDados=0;

function idSeguro() { return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function dataValida(valor) { return typeof valor === 'string' && !Number.isNaN(Date.parse(valor)); }
function dataCalendarioValida(valor) {
  const correspondencia=typeof valor==='string'&&valor.match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!correspondencia)return false;
  const ano=Number(correspondencia[1]),mes=Number(correspondencia[2]),dia=Number(correspondencia[3]),data=new Date(Date.UTC(ano,mes-1,dia));
  return data.getUTCFullYear()===ano&&data.getUTCMonth()===mes-1&&data.getUTCDate()===dia;
}
function dataLocalISO(valor) {
  const data=new Date(valor);if(Number.isNaN(data.getTime()))return null;
  return `${data.getFullYear().toString().padStart(4,'0')}-${(data.getMonth()+1).toString().padStart(2,'0')}-${data.getDate().toString().padStart(2,'0')}`;
}
function extrairDataRelatada(texto) {
  const inicio=String(texto||'').trim().slice(0,220),meses={janeiro:1,fevereiro:2,marco:3,março:3,abril:4,maio:5,junho:6,julho:7,agosto:8,setembro:9,outubro:10,novembro:11,dezembro:12};
  let correspondencia=inicio.match(/^(?:querid[oa]\s+di[aá]rio[,!:.\s-]*)?(?:hoje\s+(?:é|e)\s+|data\s*[:\-]\s*|dia\s+|em\s+)(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:\b|$)/i),dia,mes,ano;
  if(correspondencia){dia=Number(correspondencia[1]);mes=Number(correspondencia[2]);ano=Number(correspondencia[3])}
  else{correspondencia=inicio.match(/^(?:querid[oa]\s+di[aá]rio[,!:.\s-]*)?em\s+(\d{1,2})\s+de\s+([a-zç]+)\s+de\s+(\d{4})(?:\b|$)/i);if(!correspondencia)return null;dia=Number(correspondencia[1]);mes=meses[correspondencia[2].toLocaleLowerCase('pt-BR')];ano=Number(correspondencia[3])}
  if(!mes)return null;const data=new Date(Date.UTC(ano,mes-1,dia));
  if(data.getUTCFullYear()!==ano||data.getUTCMonth()!==mes-1||data.getUTCDate()!==dia)return null;
  return `${ano.toString().padStart(4,'0')}-${mes.toString().padStart(2,'0')}-${dia.toString().padStart(2,'0')}`;
}
function normalizarPosCrise(item) {
  if (!item || typeof item !== 'object') return null;
  const intensidade = valor => Number.isInteger(valor) && valor >= 0 && valor <= 10 ? valor : null;
  return { intensityBefore: intensidade(item.intensityBefore), intensityAfter: intensidade(item.intensityAfter), trigger: String(item.trigger || ''), strategy: String(item.strategy || ''), result: String(item.result || ''), notes: String(item.notes || '') };
}
function normalizarRegistro(item) {
  if (!item || typeof item.id !== 'string' || typeof item.text !== 'string' || !dataValida(item.createdAt)) return null;
  const origem = Array.isArray(item.feelings) ? item.feelings : Array.isArray(item.feeling) ? item.feeling : [item.feeling || 'Ainda não sei dizer'];
  const feelings = [...new Set(origem.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean))];
  const sentimentosPorNome=new Map(feelings.map(nome=>[nome.toLocaleLowerCase('pt-BR'),nome])),intensidades=Object.fromEntries(Object.entries(item.emotionIntensities||{}).flatMap(([nome,valor])=>{const sentimento=sentimentosPorNome.get(nome.toLocaleLowerCase('pt-BR'));return sentimento&&Number.isInteger(valor)&&valor>=0&&valor<=10?[[sentimento,valor]]:[]})),sugestoes=Array.isArray(item.emotionSuggestions)?item.emotionSuggestions.filter(x=>x&&typeof x.name==='string'&&['sim','um-pouco','nao','nao-sei'].includes(x.response)).map(x=>({name:x.name,response:x.response})):[];
  const dataInformada=item.dataRelatada||item.reportedDate||'';
  return { id: item.id, title: String(item.title || gerarTitulo(item.text, item.createdAt)), feelings, feeling: feelings[0]||'', emotionIntensities:intensidades, emotionSuggestions:sugestoes, intensity: Number.isInteger(item.intensity) && item.intensity >= 0 && item.intensity <= 10 ? item.intensity : null, text: item.text, helped: String(item.helped || ''), worsened: String(item.worsened || ''), transcription: String(item.transcription || ''), audioDuration: Number.isFinite(item.audioDuration) && item.audioDuration >= 0 ? item.audioDuration : null, strategies: Array.isArray(item.strategies) ? item.strategies.filter(x => typeof x === 'string') : [], createdAt: item.createdAt, dataRelatada: dataCalendarioValida(dataInformada) ? dataInformada : extrairDataRelatada(item.text), updatedAt: dataValida(item.updatedAt) ? item.updatedAt : null, history: Array.isArray(item.history) ? item.history : [], postCrisis: normalizarPosCrise(item.postCrisis) };
}
function status(texto, erro = false) { const el = $('#status-app'); if (!el) return; el.textContent = texto; el.classList.toggle('erro', erro); }
function alternarControlesArmazenamento(habilitados) { ['salvar-registro','baixar-backup','restaurar-backup','salvar-plano','apagar-plano','salvar-pos-crise','salvar-caixa','apagar-caixa','salvar-perfil','redefinir-perfil','salvar-relatorio','apagar-copia-antiga'].forEach(id => { $('#'+id).disabled = !habilitados; }); const gravar=$('#gravar-audio');if(gravar)gravar.disabled=!habilitados||estado.modoArmazenamento==='localStorage'||!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder||Boolean(estado.controladorAudio?.estaAtivo()); }
function informarFalha(erro) { console.error('Operação de armazenamento não concluída:', erro?.name || 'Erro', erro?.message || 'sem detalhes'); status('Não foi possível concluir agora. Seus dados anteriores não foram apagados. Recomendamos manter seu backup em local seguro.', true); }
function formatarData(valor) { return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(valor)); }
function gerarTitulo(texto, data = new Date().toISOString()) { const inicio = String(texto).trim().replace(/\s+/g, ' ').split(' ').slice(0, 7).join(' '); return inicio ? `${inicio}${String(texto).trim().split(/\s+/).length > 7 ? '…' : ''}` : `Registro de ${new Intl.DateTimeFormat('pt-BR').format(new Date(data))}`; }
function sentimentosSelecionados() { return $$('input[name="sentimento"]:checked').map(x=>x.value); }
function sentimentosDoRegistro(r){return Array.isArray(r.feelings)?r.feelings:[r.feeling||'Ainda não sei dizer'].filter(Boolean)}
function textoSentimentos(r){return sentimentosDoRegistro(r).join(' + ')||'Nenhuma emoção selecionada'}
function fecharMenu(devolverFoco=false){$('#menu-principal').classList.remove('aberto');$('#alternar-menu').setAttribute('aria-expanded','false');if(devolverFoco)$('#alternar-menu').focus()}
function ativarSecao(){const id=decodeURIComponent(location.hash.slice(1))||'inicio',alvo=document.getElementById(id),secao=alvo?.closest('main>section')||$('#inicio');if(secao.id!=='diario')interromperAudioAtivo();$$('main>section').forEach(s=>s.classList.toggle('secao-ativa',s===secao||(secao.id==='inicio'&&s.id==='apoio')));const secaoPlayer=estado.playerAtivo?.closest?.('main>section');if(secaoPlayer&&!secaoPlayer.classList.contains('secao-ativa'))estado.playerAtivo.pause();$$('#menu-principal a').forEach(a=>{const atual=a.getAttribute('href')===`#${secao.id}`;a.classList.toggle('atual',atual);if(atual)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});document.body.classList.add('navegacao-secoes');fecharMenu()}
function prepararLimpezaAvancada(){const aviso=$('#protecao-local>.aviso');if(!aviso||aviso.closest('details'))return;const detalhes=document.createElement('details'),resumo=document.createElement('summary');detalhes.id='limpeza-avancada';detalhes.className='aviso';resumo.textContent='Opções avançadas de armazenamento';aviso.before(detalhes);detalhes.append(resumo,...aviso.childNodes);aviso.remove()}
function opcoesSOS(){return $$('#config-sos input:checked').map(x=>x.value)}
function prepararSOS(){const campoTempo=$('#tempo-bloqueio').closest('.campo'),fieldset=document.createElement('fieldset');fieldset.id='config-sos';const legend=document.createElement('legend');legend.textContent='Opções disponíveis sem desbloquear';fieldset.append(legend);[['samu','SAMU 192'],['cvv','CVV 188'],['contato','Ligar para contato'],['whatsapp','WhatsApp'],['respirar','Respiração offline']].forEach(([valor,texto])=>{const label=document.createElement('label');label.className='checkbox';const input=document.createElement('input');input.type='checkbox';input.value=valor;input.checked=true;label.append(input,document.createTextNode(` ${texto}`));fieldset.append(label)});campoTempo.after(fieldset);$('#pin-desbloqueio').setAttribute('autocomplete','off')}
function salvarPreferenciasSOS(){const c=configuracaoPin();if(!c)return;try{localStorage.setItem(CHAVE_PIN,JSON.stringify({...c,sos:opcoesSOS()}));$('#status-pin').textContent='Preferências do Modo SOS salvas neste aparelho.'}catch{$('#status-pin').textContent='Não foi possível salvar as preferências do SOS.'}}
function prepararStatusUrgente(){const p=document.createElement('p');p.id='status-urgente';p.className='status';p.setAttribute('role','status');p.setAttribute('aria-live','polite');$('#form-contato').before(p)}
function statusUrgente(texto,erro=false){const el=$('#status-urgente');el.textContent=texto;el.classList.toggle('erro',erro)}
function configuracaoPin(){try{return JSON.parse(localStorage.getItem(CHAVE_PIN)||'null')}catch{return null}}
function identidadeCriptograficaPinSerializada(valor){try{const c=JSON.parse(valor||'null');return c?JSON.stringify([c.cryptoVersion??1,c.salt||null,c.verifier||c.hash||null,c.iterations??ITERACOES_PIN_LEGADO]):null}catch{return'invalida'}}
function reagirMudancaPinOutraAba(evento){if(evento.key!==CHAVE_PIN||identidadeCriptograficaPinSerializada(evento.oldValue)===identidadeCriptograficaPinSerializada(evento.newValue))return;window.PortoSeguroSync?.pausarSincronizacao?.('pin-alterado-em-outra-aba');if(evento.newValue)bloquearAgora(true);else location.reload()}
function bytesBase64(bytes){return btoa(String.fromCharCode(...bytes))}
async function derivarBitsBrutos(pin,salBase64,iteracoes){const sal=Uint8Array.from(atob(salBase64),c=>c.charCodeAt(0)),material=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);return crypto.subtle.deriveBits({name:'PBKDF2',salt:sal,iterations:iteracoes,hash:'SHA-256'},material,256)}
async function derivarPin(pin,salBase64,iteracoes=ITERACOES_PIN){const bits=await derivarBitsBrutos(pin,salBase64,iteracoes);return bytesBase64(new Uint8Array(bits))}
async function materiaisPinDosBits(bitsBrutos){const raiz=await crypto.subtle.importKey('raw',bitsBrutos,'HKDF',false,['deriveBits','deriveKey']),[verificadorBits,chave]=await Promise.all([crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(0),info:new TextEncoder().encode('portoSeguro.pin-verificacao.v2')},raiz,256),crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(0),info:new TextEncoder().encode('portoSeguro.cifragem.v1')},raiz,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])]);return{hashLegado:bytesBase64(new Uint8Array(bitsBrutos)),verifier:bytesBase64(new Uint8Array(verificadorBits)),chave}}
async function derivarMateriaisPin(pin,salBase64,iteracoes=ITERACOES_PIN){return materiaisPinDosBits(await derivarBitsBrutos(pin,salBase64,iteracoes))}
async function derivarVerificadorPin(pin,salBase64,iteracoes=ITERACOES_PIN){return(await derivarMateriaisPin(pin,salBase64,iteracoes)).verifier}
async function derivarChaveCifragem(pin,salBase64,iteracoes=ITERACOES_PIN){return(await derivarMateriaisPin(pin,salBase64,iteracoes)).chave}
function base64ComTamanho(valor,tamanho){try{return typeof valor==='string'&&Uint8Array.from(atob(valor),c=>c.charCodeAt(0)).length===tamanho}catch{return false}}
function desbloqueioCancelado(geracao){return geracao!==geracaoCarregamentoDados||document.hidden===true}
function estadoTentativasPin(){try{return JSON.parse(localStorage.getItem(CHAVE_TENTATIVAS_PIN)||'null')||{tentativas:0,bloqueadoAte:null}}catch{return{tentativas:0,bloqueadoAte:null}}}
function salvarTentativasPin(estado){try{localStorage.setItem(CHAVE_TENTATIVAS_PIN,JSON.stringify(estado))}catch{}}
function limparTentativasPin(){try{localStorage.removeItem(CHAVE_TENTATIVAS_PIN)}catch{}}
function duracaoBloqueioPin(tentativas){if(tentativas<LIMITE_TENTATIVAS_PIN)return 0;return Math.min(30*2**(tentativas-LIMITE_TENTATIVAS_PIN),300)*1000}
function habilitarFormularioPin(){$('#pin-desbloqueio').disabled=false;$('#btn-desbloquear').disabled=false}
function desabilitarFormularioPin(){$('#pin-desbloqueio').disabled=true;$('#btn-desbloquear').disabled=true}
function mostrarBloqueioPin(restanteMs){desabilitarFormularioPin();clearInterval(timerBloqueioPin);const atualizar=()=>{const b=estadoTentativasPin(),restante=b.bloqueadoAte?Date.parse(b.bloqueadoAte)-Date.now():0;if(restante<=0){clearInterval(timerBloqueioPin);habilitarFormularioPin();$('#status-desbloqueio').textContent='Você já pode tentar novamente.';return}$('#status-desbloqueio').textContent=`Muitas tentativas incorretas. Tente novamente em ${Math.ceil(restante/1000)}s.`};atualizar();timerBloqueioPin=setInterval(atualizar,1000)}
function verificarBloqueioPin(){const b=estadoTentativasPin(),restante=b.bloqueadoAte?Date.parse(b.bloqueadoAte)-Date.now():0;if(restante>0)mostrarBloqueioPin(restante);else habilitarFormularioPin()}
async function executarComBloqueioPinEntreAbas(operacao){const bloqueios=globalThis.navigator?.locks;if(!bloqueios?.request){const erro=new Error('Este navegador não oferece coordenação segura entre abas para alterar o PIN.');erro.name='PinCrossTabLockUnavailableError';throw erro}return bloqueios.request(NOME_BLOQUEIO_PIN_ENTRE_ABAS,{mode:'exclusive'},operacao)}
async function limparDadosCarregados(){geracaoCarregamentoDados++;revogarUrlsAudioRegistros();const limpezaChave=armazenamento.limparChave();estado.registros=[];estado.selecionadosRelatorio=new Set();estado.planoSeguranca=null;estado.caixaAcolhimento=null;estado.perfil=null;estado.feedbackApoio=[];estado.armazenamentoPronto=false;$('#lista-registros').replaceChildren();$('#contador-registros').textContent='0 registros';preencherPlano(null);preencherCaixa(null);preencherPerfil(null);const selecao=$('#selecao-relatorio');if(selecao)selecao.replaceChildren();alternarControlesArmazenamento(false);await limpezaChave}
async function bloquearAgora(forcar=false){if(!configuracaoPin()&&!forcar)return $('#status-pin').textContent='Configure um PIN primeiro.';limparAudioPendente();bloqueioAtivo=true;sincronizacaoNovamenteSolicitada=false;window.PortoSeguroSync?.pausarSincronizacao?.('bloqueado');clearTimeout(timerBloqueio);document.documentElement.classList.remove('pre-bloqueado');document.body.classList.add('bloqueado','sem-rolagem');$('#tela-sos').hidden=true;$('#tela-bloqueio').hidden=false;$('#pin-desbloqueio').value='';$('#status-desbloqueio').textContent='';await limparDadosCarregados();verificarBloqueioPin();if(!$('#pin-desbloqueio').disabled)$('#pin-desbloqueio').focus()}
function reiniciarInatividade(){const c=configuracaoPin();clearTimeout(timerBloqueio);if(c&&!document.body.classList.contains('bloqueado'))timerBloqueio=setTimeout(bloquearAgora,Number(c.minutes||5)*60000)}
async function configurarPin(evento){
  evento.preventDefault();const pin=$('#novo-pin').value,confirmacao=$('#confirmar-pin').value;if(!/^\d{4,8}$/.test(pin)||pin!==confirmacao)return $('#status-pin').textContent='Use de 4 a 8 números iguais nos dois campos.';if(configuracaoPin())return $('#status-pin').textContent='Para trocar o PIN com segurança, remova o PIN atual e depois crie outro. Feche antes as outras abas do Porto Seguro.';if(operacaoCriptoEmAndamento)return $('#status-pin').textContent='Aguarde a operação anterior terminar antes de tentar de novo.';
  operacaoCriptoEmAndamento=true;
  try{await executarComBloqueioPinEntreAbas(async()=>{if(configuracaoPin())return $('#status-pin').textContent='O PIN já foi configurado em outra aba. Recarregue a página antes de continuar.';let configNova=null,configPersistida=false;try{await garantirBanco();if(estado.modoArmazenamento!=='indexeddb')return $('#status-pin').textContent='A proteção cifrada por PIN requer IndexedDB. Seus dados foram preservados, mas este navegador está no modo de compatibilidade e não pode ativar o PIN agora.';const sal=crypto.getRandomValues(new Uint8Array(16)),salBase64=bytesBase64(sal),materiais=await derivarMateriaisPin(pin,salBase64,ITERACOES_PIN),chaveNova=materiais.chave;configNova={salt:salBase64,verifier:materiais.verifier,iterations:ITERACOES_PIN,minutes:Number($('#tempo-bloqueio').value),sos:opcoesSOS(),storage:'indexeddb',cryptoVersion:2,createdAt:new Date().toISOString()};localStorage.setItem(CHAVE_PIN,JSON.stringify(configNova));configPersistida=true;$('#status-pin').textContent='Cifrando seus dados neste aparelho…';await armazenamento.migrarCriptografia(chaveNova);limparTentativasPin();$('#novo-pin').value='';$('#confirmar-pin').value='';$('#status-pin').textContent='PIN ativado e dados cifrados neste aparelho. Bloqueando agora…';setTimeout(bloquearAgora,300)}catch(erro){if(configPersistida){try{if(localStorage.getItem(CHAVE_PIN)===JSON.stringify(configNova))localStorage.removeItem(CHAVE_PIN)}catch{}}throw erro}})}
  catch(erro){console.error('PIN não configurado:',erro?.name||'Erro');$('#status-pin').textContent=erro?.name==='PinStorageUnavailableError'?'A proteção por PIN requer IndexedDB, que não está disponível agora. Nenhum dado foi alterado.':erro?.name==='PinCrossTabLockUnavailableError'?'Este navegador não permite coordenar a proteção entre abas com segurança. Atualize-o ou use outro navegador para ativar o PIN; nenhum dado foi alterado.':'Não foi possível concluir a ativação do PIN. O banco não foi alterado parcialmente; se a configuração continuar salva, o mesmo PIN permite retomar com segurança.'}
  finally{operacaoCriptoEmAndamento=false}
}
async function desbloquear(evento){
  evento.preventDefault();
  const identidadePinDuranteDesbloqueio=valor=>{try{const config=typeof valor==='string'?JSON.parse(valor||'null'):valor;return config?JSON.stringify([config.cryptoVersion??1,config.salt||null,config.verifier||config.hash||null,config.iterations??ITERACOES_PIN_LEGADO]):null}catch{return'invalida'}};
  const bloqueio=estadoTentativasPin(),restante=bloqueio.bloqueadoAte?Date.parse(bloqueio.bloqueadoAte)-Date.now():0;
  if(restante>0)return mostrarBloqueioPin(restante);
  const c=configuracaoPin(),pin=$('#pin-desbloqueio').value,identidadePinInicial=identidadePinDuranteDesbloqueio(c);
  if(!c||!/^\d{4,8}$/.test(pin))return $('#status-desbloqueio').textContent='Digite o PIN e toque em Desbloquear.';
  if(operacaoCriptoEmAndamento)return;
  const iteracoesAtuais=c.iterations??ITERACOES_PIN_LEGADO,versaoCripto=c.cryptoVersion??1;
  if(![1,2].includes(versaoCripto))return $('#status-desbloqueio').textContent='A configuração deste PIN usa uma versão incompatível. Nenhum dado foi alterado.';
  const credencialBemFormada=versaoCripto===2?base64ComTamanho(c.verifier,32):base64ComTamanho(c.hash,32);
  if(!base64ComTamanho(c.salt,16)||!Number.isInteger(iteracoesAtuais)||iteracoesAtuais<100000||iteracoesAtuais>2000000||!credencialBemFormada)return $('#status-desbloqueio').textContent='A configuração deste PIN está inválida. Nenhum dado foi alterado.';

  const geracaoDesbloqueio=geracaoCarregamentoDados;
  operacaoCriptoEmAndamento=true;desabilitarFormularioPin();$('#status-desbloqueio').textContent='Desbloqueando…';
  let fallbackSemCifra=false,configuracaoReforcada=false,falhaAoReforcar=false,pinKdfLegado=iteracoesAtuais<ITERACOES_PIN;
  try{
    let tokenEstadoCriptografia=null;
    if(armazenamento.capturarEstadoCriptografia)tokenEstadoCriptografia=await armazenamento.capturarEstadoCriptografia();
    if(identidadePinDuranteDesbloqueio(configuracaoPin())!==identidadePinInicial)throw Object.assign(new Error('A configuração do PIN mudou durante o desbloqueio.'),{name:'CryptoStateChangedError'});
    const materiais=await derivarMateriaisPin(pin,c.salt,iteracoesAtuais);
    if(desbloqueioCancelado(geracaoDesbloqueio)){await bloquearAgora(true);return}
    if(identidadePinDuranteDesbloqueio(configuracaoPin())!==identidadePinInicial)throw Object.assign(new Error('A configuração do PIN mudou durante o desbloqueio.'),{name:'CryptoStateChangedError'});
    const credencialCorreta=versaoCripto===2?materiais.verifier===c.verifier:materiais.hashLegado===c.hash;
    if(!credencialCorreta){
      $('#pin-desbloqueio').value='';const tentativas=(bloqueio.tentativas||0)+1,duracao=duracaoBloqueioPin(tentativas);
      if(duracao>0){salvarTentativasPin({tentativas,bloqueadoAte:new Date(Date.now()+duracao).toISOString()});mostrarBloqueioPin(duracao)}
      else{salvarTentativasPin({tentativas,bloqueadoAte:null});$('#status-desbloqueio').textContent='PIN incorreto.'}
      return;
    }

    const chaveDerivada=materiais.chave,bancoJaInicializado=estado.bancoInicializado;
    await armazenamento.definirChave(chaveDerivada,tokenEstadoCriptografia);
    if(desbloqueioCancelado(geracaoDesbloqueio)){await bloquearAgora(true);return}
    await garantirBanco();
    if(desbloqueioCancelado(geracaoDesbloqueio)){await bloquearAgora(true);return}
    if(estado.modoArmazenamento!=='indexeddb'){fallbackSemCifra=true;await armazenamento.limparChave()}
    else{
      if(bancoJaInicializado)await armazenamento.ativarCriptografiaInicial();
      if(desbloqueioCancelado(geracaoDesbloqueio)){await bloquearAgora(true);return}
      if(versaoCripto===1){
        try{
          const atual=configuracaoPin(),iteracoesConfig=atual?.iterations??ITERACOES_PIN_LEGADO;
          if((atual?.cryptoVersion??1)===1&&atual?.salt===c.salt&&atual?.hash===c.hash&&iteracoesConfig===iteracoesAtuais){
            const{hash,...restanteConfig}=atual;
            localStorage.setItem(CHAVE_PIN,JSON.stringify({...restanteConfig,iterations:iteracoesAtuais,verifier:materiais.verifier,cryptoVersion:2,migratedAt:new Date().toISOString()}));configuracaoReforcada=true;
          }
        }catch{falhaAoReforcar=true}
      }
    }
    if(desbloqueioCancelado(geracaoDesbloqueio)){await bloquearAgora(true);return}

    limparTentativasPin();clearInterval(timerBloqueioPin);habilitarFormularioPin();bloqueioAtivo=false;$('#tela-bloqueio').hidden=true;document.body.classList.remove('bloqueado','sem-rolagem');document.documentElement.classList.remove('pre-bloqueado');reiniciarInatividade();
    await carregarDados(estado.hashInicialPendente);
    if(desbloqueioCancelado(geracaoDesbloqueio)||bloqueioAtivo){await bloquearAgora(true);return}
    estado.hashInicialPendente=null;
    if(fallbackSemCifra){$('#status-pin').textContent='PIN validado, mas o IndexedDB está indisponível. O modo de compatibilidade usa dados sem cifragem do aplicativo; o PIN foi mantido para não arriscar o acesso ao banco protegido.';status('Modo de compatibilidade: o PIN foi validado, mas estes dados locais não estão cifrados pelo aplicativo. Não remova o PIN até o IndexedDB voltar a funcionar.',true)}
    else if(falhaAoReforcar)$('#status-pin').textContent='PIN validado. A atualização segura da configuração não pôde ser salva agora e será tentada novamente no próximo desbloqueio.';
    else if(configuracaoReforcada&&pinKdfLegado)$('#status-pin').textContent='Configuração do PIN reforçada. Como este PIN usa parâmetros antigos, remova-o e crie outro para atualizar também a derivação.';
    else if(configuracaoReforcada)$('#status-pin').textContent='Configuração do PIN atualizada com verificação separada da chave de cifragem.';
    else if(pinKdfLegado)$('#status-pin').textContent='PIN legado validado. Para atualizar a derivação, remova o PIN e crie outro com as demais abas fechadas.';
    $('#inicio').focus?.();
  }catch(erro){
    console.error('Não foi possível preparar a criptografia local:',erro?.name||'Erro');
    await bloquearAgora(true);
    $('#status-desbloqueio').textContent=erro?.name==='PinStorageUnavailableError'?'PIN correto, mas o armazenamento cifrado está indisponível. Seus dados não foram alterados.':'Não foi possível validar ou preparar a proteção dos dados. Tente novamente.';
  }finally{
    operacaoCriptoEmAndamento=false;
    if(bloqueioAtivo)verificarBloqueioPin();
  }
}
async function removerPin(){
  const configuracaoInicial=configuracaoPin(),identidadePinInicial=identidadeCriptograficaPinSerializada(localStorage.getItem(CHAVE_PIN));if(!configuracaoInicial)return $('#status-pin').textContent='Nenhum PIN está configurado.';if(operacaoCriptoEmAndamento)return $('#status-pin').textContent='Aguarde a operação anterior terminar antes de tentar de novo.';if(estado.modoArmazenamento==='localStorage')return $('#status-pin').textContent='Não é seguro remover o PIN enquanto o IndexedDB está indisponível, porque não podemos confirmar a decifragem do banco protegido. Seus dados e a configuração foram preservados.';if(!confirm('Remover a proteção por PIN deste aparelho? Os dados deixarão de ser criptografados e voltarão a ficar em texto simples, como antes de ativar o PIN. Feche antes as outras abas do Porto Seguro.'))return;operacaoCriptoEmAndamento=true;
  try{await executarComBloqueioPinEntreAbas(async()=>{const configuracaoAtual=configuracaoPin(),identidadePinAtual=identidadeCriptograficaPinSerializada(localStorage.getItem(CHAVE_PIN));if(!configuracaoAtual)return $('#status-pin').textContent='O PIN já foi removido em outra aba.';if(identidadePinAtual!==identidadePinInicial){await bloquearAgora(true);return $('#status-pin').textContent='O PIN foi alterado em outra aba. Recarregue a página antes de tentar removê-lo.'}let decifragemConcluida=false,configuracaoRemovida=false;try{await garantirBanco();if(estado.modoArmazenamento!=='indexeddb')throw Object.assign(new Error('IndexedDB indisponível.'),{name:'PinStorageUnavailableError'});$('#status-pin').textContent='Decifrando seus dados…';await armazenamento.migrarCriptografia(null);decifragemConcluida=true;localStorage.removeItem(CHAVE_PIN);configuracaoRemovida=!configuracaoPin();if(!configuracaoRemovida)throw new Error('A configuração do PIN não pôde ser removida.');limparTentativasPin();clearInterval(timerBloqueioPin);habilitarFormularioPin();clearTimeout(timerBloqueio);const precisaRecarregar=bloqueioAtivo||!estado.armazenamentoPronto;bloqueioAtivo=false;$('#tela-bloqueio').hidden=true;document.body.classList.remove('bloqueado','sem-rolagem');document.documentElement.classList.remove('pre-bloqueado');if(precisaRecarregar)await carregarDados(estado.hashInicialPendente);estado.hashInicialPendente=null;$('#status-pin').textContent='Proteção por PIN removida. Os dados voltaram a ficar sem criptografia neste aparelho.'}catch(erro){console.error('Não foi possível remover a criptografia:',erro?.name||'Erro');if(configuracaoRemovida){bloqueioAtivo=false;$('#tela-bloqueio').hidden=true;document.body.classList.remove('bloqueado','sem-rolagem');document.documentElement.classList.remove('pre-bloqueado');$('#status-pin').textContent='O PIN foi removido e os dados já estão sem criptografia, mas a tela não conseguiu recarregá-los. Recarregue a página para continuar.'}else if(decifragemConcluida){await bloquearAgora();$('#status-desbloqueio').textContent='Os dados foram decifrados, mas a configuração do PIN não pôde ser removida. Desbloquear novamente com o mesmo PIN restaurará a proteção; nenhum dado foi apagado.'}else $('#status-pin').textContent='Não foi possível remover o PIN agora sem risco de perder acesso aos dados. Tente novamente.'}})}catch(erro){console.error('Não foi possível coordenar a remoção do PIN:',erro?.name||'Erro');$('#status-pin').textContent=erro?.name==='PinCrossTabLockUnavailableError'?'Este navegador não permite coordenar a proteção entre abas com segurança. Atualize-o ou use outro navegador para remover o PIN; seus dados e a configuração foram preservados.':'Não foi possível iniciar a remoção segura do PIN. Tente novamente.'}
  finally{operacaoCriptoEmAndamento=false}
}
async function apagarCopiaAntiga(){const migracao=await armazenamento.buscarMetadado('migracaoLocalStorageV1'),backup=Date.parse(localStorage.getItem(CHAVE_BACKUP_RECENTE)||'');if(!migracao?.completedAt)return $('#status-pin').textContent='A migração ainda não foi validada; a cópia antiga foi preservada.';if(!Number.isFinite(backup)||Date.now()-backup>30*86400000)return $('#status-pin').textContent='Baixe primeiro um backup JSON recente. Nenhuma cópia foi removida.';if(!confirm('Você confirma que baixou e guardou um backup recente e deseja remover somente as cópias antigas?'))return;try{await armazenamento.apagarCopiasCompatibilidade();$('#limpeza-avancada').hidden=true;$('#status-pin').textContent='Cópias antigas removidas. O diário atual no IndexedDB foi preservado.'}catch(erro){$('#status-pin').textContent=erro?.name==='FallbackPendingChangesError'?'Outra aba possui alterações no modo de compatibilidade aguardando reconciliação. Nenhuma cópia foi removida.':'Não foi possível remover as cópias antigas agora; seus dados foram preservados.'}}

function normalizarPlano(item) {
  if (!item || typeof item !== 'object') return null;
  const plano = { id: 'plano-pessoal', updatedAt: dataValida(item.updatedAt) ? item.updatedAt : new Date().toISOString() };
  CAMPOS_PLANO.forEach(campo => { plano[campo] = String(item[campo] || ''); });
  return plano;
}
function preencherPlano(plano) {
  CAMPOS_PLANO.forEach(campo => { $(`#plano-${campo}`).value = plano?.[campo] || ''; });
  $('#estado-plano').textContent = plano?.updatedAt ? `Atualizado em ${formatarData(plano.updatedAt)}` : 'Ainda não salvo';
}
function planoDoFormulario() {
  const plano = { id: 'plano-pessoal', updatedAt: new Date().toISOString() };
  CAMPOS_PLANO.forEach(campo => { plano[campo] = $(`#plano-${campo}`).value.trim(); });
  return plano;
}
async function salvarPlano(evento) {
  evento.preventDefault();
  const plano = planoDoFormulario();
  if (!CAMPOS_PLANO.some(campo => plano[campo])) { $('#status-plano').textContent = 'Preencha pelo menos um campo antes de salvar.'; return; }
  const botao = $('#salvar-plano'); botao.disabled = true;
  try { await armazenamento.salvarPlanoSeguranca(plano); estado.planoSeguranca = plano; preencherPlano(plano); $('#status-plano').textContent = 'Plano salvo somente neste aparelho.'; }
  catch (erro) { console.error('Plano pessoal não salvo:', erro?.name || 'Erro'); $('#status-plano').textContent = 'Não foi possível salvar o plano neste navegador. Nenhum dado anterior foi apagado.'; }
  finally { botao.disabled = false; }
}
async function apagarPlano() {
  if (!estado.planoSeguranca) { $('#status-plano').textContent = 'Ainda não há um plano salvo.'; return; }
  if (!confirm('Apagar todo o plano pessoal deste aparelho? Essa ação não pode ser desfeita.')) return;
  try { await armazenamento.excluirPlanoSeguranca(); estado.planoSeguranca = null; preencherPlano(null); $('#status-plano').textContent = 'Plano apagado deste aparelho.'; }
  catch (erro) { console.error('Plano pessoal não apagado:', erro?.name || 'Erro'); $('#status-plano').textContent = 'Não foi possível apagar o plano agora.'; }
}
function limparPosCrise() {
  $('#form-pos-crise').reset(); $('#pos-valor-antes').textContent = '5'; $('#pos-valor-depois').textContent = '5'; $('#pos-intensidade-antes').disabled = false; $('#pos-intensidade-depois').disabled = false;
}
async function salvarPosCrise(evento) {
  evento.preventDefault();
  if (!estado.armazenamentoPronto) { $('#status-pos-crise').textContent = 'Aguarde enquanto preparamos o armazenamento local.'; return; }
  const agora = new Date().toISOString();
  const postCrisis = { intensityBefore: $('#pos-incerta-antes').checked ? null : Number($('#pos-intensidade-antes').value), intensityAfter: $('#pos-incerta-depois').checked ? null : Number($('#pos-intensidade-depois').value), trigger: $('#pos-gatilho').value.trim(), strategy: $('#pos-estrategia').value.trim(), result: $('#pos-resultado').value.trim(), notes: $('#pos-observacoes').value.trim() };
  if (!postCrisis.trigger && !postCrisis.strategy && !postCrisis.result && !postCrisis.notes && postCrisis.intensityBefore === null && postCrisis.intensityAfter === null) { $('#status-pos-crise').textContent = 'Preencha ao menos uma informação antes de salvar.'; return; }
  const antes = postCrisis.intensityBefore === null ? 'não informada' : `${postCrisis.intensityBefore}/10`, depois = postCrisis.intensityAfter === null ? 'não informada' : `${postCrisis.intensityAfter}/10`;
  const partes = [`Intensidade antes: ${antes}. Intensidade depois: ${depois}.`, postCrisis.trigger && `Possível gatilho: ${postCrisis.trigger}`, postCrisis.strategy && `Estratégia utilizada: ${postCrisis.strategy}`, postCrisis.result && `Resultado percebido: ${postCrisis.result}`, postCrisis.notes && `Para lembrar ou conversar depois: ${postCrisis.notes}`].filter(Boolean);
  const registro = { id: idSeguro(), title: `Registro pós-crise — ${new Intl.DateTimeFormat('pt-BR').format(new Date(agora))}`, feelings: ['Ainda não sei dizer'], feeling: 'Ainda não sei dizer', intensity: postCrisis.intensityAfter, text: partes.join('\n\n') || 'Registro pós-crise de intensidade.', helped: postCrisis.result, worsened: postCrisis.trigger, transcription:'', audioDuration:null, strategies: postCrisis.strategy ? [postCrisis.strategy] : [], createdAt: agora, updatedAt: null, history: [], postCrisis };
  const botao = $('#salvar-pos-crise'); botao.disabled = true;
  try { await armazenamento.salvar(registro); estado.registros.unshift(registro); limparPosCrise(); renderizar(); $('#status-pos-crise').textContent = 'Registro pós-crise salvo no diário deste aparelho.'; }
  catch (erro) { console.error('Registro pós-crise não salvo:', erro?.name || 'Erro'); $('#status-pos-crise').textContent = 'Não foi possível salvar agora. Nenhum registro anterior foi apagado.'; }
  finally { botao.disabled = false; }
}
function arquivoValido(arquivo, tipo, limite) { return !arquivo || (arquivo.type.startsWith(tipo) && arquivo.size <= limite); }
function mostrarMidiaCaixa(caixa) {
  const foto=$('#preview-caixa-foto'), audio=$('#preview-caixa-audio');try{$('audio',audio)?.pause()}catch{}foto.replaceChildren(); audio.replaceChildren();if(estado.urlAudioCaixa)URL.revokeObjectURL(estado.urlAudioCaixa);estado.urlAudioCaixa=null;
  if(caixa?.photo instanceof Blob){const img=document.createElement('img');img.alt='Foto guardada na caixa de acolhimento';img.className='foto-acolhimento';img.src=URL.createObjectURL(caixa.photo);foto.append(img)}
  if(caixa?.audio instanceof Blob){const player=document.createElement('audio');player.controls=true;estado.urlAudioCaixa=URL.createObjectURL(caixa.audio);player.src=estado.urlAudioCaixa;configurarPlayerExclusivo(player,'Áudio da caixa de acolhimento');audio.append(player)}
}
function preencherCaixa(caixa){['mensagem','funciona','lembranca','exercicio'].forEach(c=>{$(`#caixa-${c}`).value=caixa?.[c]||''});mostrarMidiaCaixa(caixa)}
async function salvarCaixa(evento){evento.preventDefault();const foto=$('#caixa-foto').files[0],audio=$('#caixa-audio').files[0];if(!arquivoValido(foto,'image/',4_000_000))return $('#status-caixa').textContent='Escolha uma imagem JPG, PNG ou WebP de até 4 MB.';if(!arquivoValido(audio,'audio/',6_000_000))return $('#status-caixa').textContent='Escolha um áudio de até 6 MB.';const atual=estado.caixaAcolhimento||{};const caixa={id:'minha-caixa',mensagem:$('#caixa-mensagem').value.trim(),funciona:$('#caixa-funciona').value.trim(),lembranca:$('#caixa-lembranca').value.trim(),exercicio:$('#caixa-exercicio').value.trim(),photo:foto||atual.photo||null,audio:audio||atual.audio||null,updatedAt:new Date().toISOString()};if(!caixa.mensagem&&!caixa.funciona&&!caixa.lembranca&&!caixa.exercicio&&!caixa.photo&&!caixa.audio)return $('#status-caixa').textContent='Adicione pelo menos um item à sua caixa.';try{await armazenamento.salvarCaixaAcolhimento(caixa);estado.caixaAcolhimento=caixa;$('#caixa-foto').value='';$('#caixa-audio').value='';mostrarMidiaCaixa(caixa);$('#status-caixa').textContent='Caixa de acolhimento salva neste aparelho.'}catch(e){console.error('Caixa não salva:',e?.name||'Erro');$('#status-caixa').textContent='Não foi possível salvar a caixa agora.'}}
async function apagarCaixa(){if(!estado.caixaAcolhimento)return $('#status-caixa').textContent='Ainda não há uma caixa salva.';if(!confirm('Apagar toda a caixa de acolhimento deste aparelho?'))return;try{await armazenamento.excluirCaixaAcolhimento();estado.caixaAcolhimento=null;preencherCaixa(null);$('#status-caixa').textContent='Caixa apagada deste aparelho.'}catch{$('#status-caixa').textContent='Não foi possível apagar a caixa agora.'}}
function temConteudoRegistro(texto,{pendente=false,existente=false,remover=false}={}){return Boolean(String(texto||'').trim()||pendente||(existente&&!remover))}
function decidirMutacaoAudio({pendente=false,existente=false,remover=false}={}){if(pendente)return'substituir';if(existente&&remover)return'remover';return'manter'}
function assinaturaRegistroSemAudio(dados){const{audioDuration,...campos}=dados;return JSON.stringify(campos)}
function mensagemFalhaAudioSalvamento(erro,acao='substituir'){if(acao==='remover')return'Não foi possível remover o áudio agora. O áudio anterior foi preservado e você pode tentar novamente ou cancelar a edição.';if(erro?.name==='QuotaExceededError')return'O espaço local acabou. O texto foi preservado, e a gravação continua nesta tela para você tentar novamente ou descartar.';if(erro?.name==='AudioStorageUnavailableError')return'Este navegador não oferece armazenamento adequado para áudio. O texto foi preservado, e a gravação continua nesta tela.';if(erro?.name==='InvalidAudioError'||erro?.name==='AudioTooLargeError')return'O áudio não pôde ser armazenado por ser inválido ou exceder 8 MB. O texto foi preservado.';return'Não foi possível guardar o áudio. O texto foi preservado, e a gravação continua nesta tela para você tentar novamente ou descartar.'}
function revogarUrlAudioFormulario(){const player=$('#preview-audio-diario');try{player.pause()}catch{}if(estado.audioUrl)URL.revokeObjectURL(estado.audioUrl);estado.audioUrl=null;player.removeAttribute('src');try{player.load()}catch{}}
function atualizarControlesAudio(fase=estado.controladorAudio?.estado?.()||'idle'){
  const ativo=['requesting','recording','stopping'].includes(fase),gravando=fase==='recording',desligando=fase==='stopping';
  $('#estado-gravacao').hidden=!(gravando||desligando);$('.estado-gravacao strong').textContent=desligando?'Finalizando e desligando o microfone':'Gravando';$('#gravar-audio').disabled=!estado.armazenamentoPronto||estado.modoArmazenamento==='localStorage'||!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder||ativo;$('#parar-audio').disabled=!gravando;
  if(fase==='requesting'){$('#status-audio').classList.remove('erro');$('#status-audio').textContent='Aguardando sua decisão sobre a permissão do microfone…'}
  if(fase==='recording'){$('#status-audio').classList.remove('erro');$('#status-audio').textContent='Gravação ativa. Toque em “Parar gravação” quando terminar.';$('#parar-audio').focus({preventScroll:true})}
  if(fase==='stopping')$('#status-audio').textContent='Finalizando a gravação…';
}
function configurarPlayerExclusivo(player,rotulo){player.setAttribute('aria-label',rotulo);player.addEventListener('play',()=>{if(estado.controladorAudio?.estaAtivo()){player.pause();$('#status-audio').textContent='Finalize a gravação antes de reproduzir outro áudio.';return}if(estado.playerAtivo&&estado.playerAtivo!==player)estado.playerAtivo.pause();estado.playerAtivo=player});player.addEventListener('pause',()=>{if(estado.playerAtivo===player)estado.playerAtivo=null});player.addEventListener('ended',()=>{if(estado.playerAtivo===player)estado.playerAtivo=null})}
function mostrarPreviewAudio(origem='nova'){
  const temUrl=Boolean(estado.audioUrl),nova=origem==='nova';$('#resultado-audio').hidden=!temUrl;if(!temUrl)return;
  $('#rotulo-preview-audio').textContent=nova?'Nova gravação pronta para ouvir antes de salvar:':'Áudio atual deste registro:';
  $('#duracao-audio').textContent=Number.isFinite(estado.audioDuracao)?`Duração: ${audioLocal.formatarDuracao(estado.audioDuracao)}.`:'Duração disponível no player.';
  $('#descartar-audio').hidden=!estado.audioPendente;const remover=$('#alternar-remocao-audio');remover.hidden=!estado.audioOriginalExiste||Boolean(estado.audioPendente);remover.textContent=estado.removerAudio?'Manter áudio existente':'Remover áudio ao salvar';remover.classList.toggle('botao-perigo',!estado.removerAudio);remover.classList.toggle('botao-secundario',estado.removerAudio);
}
function limparAudioPendente(mensagem=''){
  estado.tokenAudioEdicao++;estado.audioCarregando=false;estado.audioErroCarregamento=false;estado.audioRetryRegistroId=null;estado.audioRetryAssinatura=null;estado.audioRetryAcao=null;estado.controladorAudio?.liberar();revogarUrlAudioFormulario();estado.audioPendente=null;estado.audioDuracao=null;estado.audioOriginalExiste=false;estado.audioOriginalDuracao=null;estado.removerAudio=false;$('#resultado-audio').hidden=true;$('#estado-gravacao').hidden=true;$('#tempo-gravacao').textContent='00:00';$('#duracao-audio').textContent='';$('#erro-preview-audio').hidden=true;$('#status-audio').classList.remove('erro');atualizarControlesAudio('idle');if(mensagem)$('#status-audio').textContent=mensagem;else $('#status-audio').textContent='';
}
function obterControladorAudio(){
  if(estado.controladorAudio)return estado.controladorAudio;
  estado.controladorAudio=audioLocal.criarControlador({
    aoEstado:atualizarControlesAudio,
    aoTempo:segundos=>{$('#tempo-gravacao').textContent=audioLocal.formatarDuracao(segundos)},
    aoPronto:({blob,duracao,motivo})=>{revogarUrlAudioFormulario();estado.audioPendente=blob;estado.audioDuracao=duracao;estado.removerAudio=false;if(estado.audioRetryRegistroId){estado.audioRetryAcao='substituir';$('#salvar-registro').textContent='Tentar salvar áudio e alterações'}estado.audioUrl=URL.createObjectURL(blob);const player=$('#preview-audio-diario');player.src=estado.audioUrl;$('#erro-preview-audio').hidden=true;mostrarPreviewAudio('nova');const texto=motivo==='limite-duracao'?'A gravação chegou ao limite de 5 minutos e foi parada. Ouça antes de salvar.':motivo==='interrompida'?'A gravação foi interrompida ao sair da tela. O trecho capturado está disponível para revisão.':'Gravação pronta. Ouça e depois salve o diário para guardá-la.';$('#status-audio').classList.remove('erro');$('#status-audio').textContent=texto;player.focus({preventScroll:true})},
    aoErro:({mensagem})=>{atualizarControlesAudio('idle');$('#status-audio').textContent=mensagem;$('#status-audio').classList.add('erro')},
    aoDescartar:()=>{atualizarControlesAudio('idle');$('#status-audio').classList.remove('erro');$('#status-audio').textContent='A solicitação ou gravação foi encerrada. Nenhum áudio novo foi salvo.'}
  });
  return estado.controladorAudio;
}
async function consultarEspacoAudio(){try{const estimativa=await navigator.storage?.estimate?.(),livre=estimativa?.quota-estimativa?.usage;if(Number.isFinite(livre)&&livre<10_000_000)return'O armazenamento deste navegador está quase cheio; a gravação pode não ser salva.'}catch{}return''}
async function gravarAudio(){
  if(estado.modoArmazenamento==='localStorage')return $('#status-audio').textContent='A gravação requer IndexedDB, que não está disponível neste navegador. Você pode continuar usando o diário em texto.';
  if(estado.audioCarregando)return $('#status-audio').textContent='Aguarde o áudio atual terminar de carregar antes de gravar outro.';
  if(estado.audioErroCarregamento)return $('#status-audio').textContent='O áudio atual não pôde ser verificado. Salve apenas o texto ou abra esta edição novamente antes de substituir o áudio.';
  const controlador=obterControladorAudio();if(controlador.estaAtivo())return;
  if(estado.audioPendente&&!confirm('Ao concluir uma nova gravação, ela substituirá a prévia atual. Deseja continuar?'))return;
  if(estado.playerAtivo){try{estado.playerAtivo.pause()}catch{}estado.playerAtivo=null}$('#status-audio').classList.remove('erro');const inicio=controlador.iniciar(),avisoEspaco=consultarEspacoAudio();const iniciou=await inicio;if(iniciou){const aviso=await avisoEspaco;if(aviso&&controlador.estado()==='recording')$('#status-audio').textContent=`Gravação ativa. ${aviso}`}
}
function pararGravacaoAudio(){obterControladorAudio().parar('manual')}
function interromperAudioAtivo(){const controlador=estado.controladorAudio;if(!controlador?.estaAtivo())return false;controlador.interromper();return true}
async function carregarAudioEdicao(registro){
  const token=++estado.tokenAudioEdicao,id=registro.id;estado.audioCarregando=true;estado.audioErroCarregamento=false;revogarUrlAudioFormulario();estado.audioPendente=null;estado.audioOriginalExiste=false;estado.audioOriginalDuracao=null;estado.audioDuracao=null;estado.removerAudio=false;$('#resultado-audio').hidden=true;$('#status-audio').classList.remove('erro');$('#status-audio').textContent='Verificando se este registro possui áudio local…';
  try{const item=await armazenamento.buscarAudioDiario(id);if(token!==estado.tokenAudioEdicao||$('#registro-id').value!==id)return;if(!item?.blob||item.blob.size<=0){$('#status-audio').textContent='Este registro não possui áudio local neste aparelho.';return}estado.audioOriginalExiste=true;estado.audioOriginalDuracao=Number.isFinite(registro.audioDuration)&&registro.audioDuration>=0?registro.audioDuration:null;estado.audioDuracao=estado.audioOriginalDuracao;estado.audioUrl=URL.createObjectURL(item.blob);$('#preview-audio-diario').src=estado.audioUrl;$('#erro-preview-audio').hidden=true;mostrarPreviewAudio('existente');$('#status-audio').textContent='Áudio existente carregado. Remover ou substituir só terá efeito ao salvar as alterações.'}catch(erro){if(token===estado.tokenAudioEdicao){estado.audioErroCarregamento=true;$('#status-audio').textContent='Não foi possível verificar o áudio deste registro. Tente abrir a edição novamente; nada será alterado enquanto isso.';$('#status-audio').classList.add('erro')}}finally{if(token===estado.tokenAudioEdicao)estado.audioCarregando=false}
}
async function descartarAudio(){
  if(!estado.audioPendente)return;if(!confirm('Descartar esta nova gravação? O texto e o áudio anterior, se houver, serão preservados.'))return;
  const salvamentoParcial=Boolean(estado.audioRetryRegistroId);revogarUrlAudioFormulario();estado.audioPendente=null;estado.audioDuracao=estado.audioOriginalDuracao;estado.removerAudio=false;$('#status-audio').classList.remove('erro');if(salvamentoParcial){const tinhaOriginal=estado.audioOriginalExiste;limparFormulario();status(tinhaOriginal?'O texto já estava salvo. A nova gravação foi descartada e o áudio anterior foi preservado.':'O texto já estava salvo. A gravação pendente foi descartada.');return}if(estado.audioOriginalExiste){const registro=estado.registros.find(r=>r.id===$('#registro-id').value);if(registro)await carregarAudioEdicao(registro)}else{$('#resultado-audio').hidden=true;$('#status-audio').textContent='Nova gravação descartada. O texto do diário foi preservado.'}
}
function alternarRemocaoAudio(){if(!estado.audioOriginalExiste||estado.audioPendente)return;estado.removerAudio=!estado.removerAudio;if(estado.audioRetryRegistroId&&['remover','manter'].includes(estado.audioRetryAcao)){estado.audioRetryAcao=estado.removerAudio?'remover':'manter';$('#salvar-registro').textContent=estado.removerAudio?'Tentar remover áudio':'Concluir mantendo áudio';status(estado.removerAudio?'O texto já estava salvo. Você pode tentar remover o áudio novamente.':'O texto já estava salvo. O áudio anterior será mantido.')}mostrarPreviewAudio('existente');$('#status-audio').classList.remove('erro');$('#status-audio').textContent=estado.removerAudio?'O áudio será removido somente quando você salvar as alterações. Cancelar edição o mantém.':'O áudio existente será mantido.'}
function cancelarEdicao(){const parcial=Boolean(estado.audioRetryRegistroId),acaoRetry=estado.audioRetryAcao;limparFormulario();status(acaoRetry==='remover'?'A tentativa de remoção foi cancelada; o texto salvo antes da falha e o áudio anterior foram preservados.':acaoRetry==='manter'?'O áudio anterior foi mantido. O texto salvo antes da falha foi preservado.':parcial?'A gravação pendente foi descartada; o texto salvo antes da falha foi preservado.':'Edição cancelada; nenhuma alteração foi salva.')}
function valoresMarcados(seletor){return $$(`${seletor} input:checked`).map(x=>x.value)}
function perfilDoFormulario(){return{id:'meu-perfil',nome:$('#perfil-nome').value.trim(),tom:$('#perfil-tom').value,resposta:$('#perfil-resposta').value,orientacao:$('#perfil-orientacao').value,conforta:$('#perfil-conforta').value.trim(),evitar:$('#perfil-evitar').value.trim(),ajuda:$('#perfil-ajuda').value.trim(),piora:$('#perfil-piora').value.trim(),sinais:$('#perfil-sinais').value.trim(),fazer:$('#perfil-fazer').value.trim(),naoFazer:$('#perfil-nao-fazer').value.trim(),ambiente:valoresMarcados('#perfil-ambiente'),lembretes:valoresMarcados('#perfil-lembretes'),areas:[...valoresMarcados('#perfil-areas'),$('#perfil-outra-area').value.trim()].filter(Boolean),diagnosticos:$('#perfil-diagnosticos').value.trim(),medicacoes:$('#perfil-medicacoes').value.trim(),updatedAt:new Date().toISOString()}}
function preencherPerfil(p){const v=p||{};['nome','conforta','evitar','ajuda','piora','sinais','fazer','nao-fazer','outra-area','diagnosticos','medicacoes'].forEach(c=>{$(`#perfil-${c}`).value=v[c==='nao-fazer'?'naoFazer':c==='outra-area'?'outraArea':c]||''});$('#perfil-tom').value=v.tom||'neutra';$('#perfil-resposta').value=v.resposta||'escuta';$('#perfil-orientacao').value=v.orientacao||'uma-coisa';[['#perfil-ambiente',v.ambiente],['#perfil-lembretes',v.lembretes],['#perfil-areas',v.areas]].forEach(([s,a])=>$$(`${s} input`).forEach(x=>x.checked=(a||[]).includes(x.value)));$('#estado-perfil').textContent=v.updatedAt?`Atualizado em ${formatarData(v.updatedAt)}`:'Ainda não salvo'}
async function salvarPerfil(evento){evento?.preventDefault();const p=perfilDoFormulario();try{await armazenamento.salvarPerfilAcolhimento(p);estado.perfil=p;preencherPerfil(p);preencherNomeRelatorio();$('#status-perfil').textContent='Perfil salvo automaticamente neste aparelho.'}catch(e){console.error('Perfil não salvo:',e?.name||'Erro');$('#status-perfil').textContent='Não foi possível salvar o perfil agora.'}}
let timerPerfil;function agendarPerfil(){clearTimeout(timerPerfil);timerPerfil=setTimeout(()=>salvarPerfil(),700)}
async function redefinirPerfil(){if(!estado.perfil)return $('#status-perfil').textContent='Ainda não há perfil salvo.';if(!confirm('Redefinir todas as respostas do Perfil de Acolhimento?'))return;clearTimeout(timerPerfil);try{await armazenamento.excluirPerfilAcolhimento();estado.perfil=null;$('#form-perfil').reset();preencherPerfil(null);preencherNomeRelatorio();$('#status-perfil').textContent='Perfil redefinido. O apoio neutro continua disponível.'}catch{$('#status-perfil').textContent='Não foi possível redefinir o perfil.'}}
function contextoApoio(){const atual=$('#texto-registro').value.trim()?{feelings:sentimentosSelecionados(),intensity:$('#intensidade-incerta').checked?null:Number($('#intensidade-registro').value),text:$('#texto-registro').value}:estado.registros[0];return atual||null}
function escolherFrase(){const p=estado.perfil||{},r=contextoApoio(),sent=new Set(r?sentimentosDoRegistro(r):[]),texto=(r?.text||'').toLocaleLowerCase('pt-BR'),alta=Number.isInteger(r?.intensity)&&r.intensity>=7;let frases=[];if(sent.has('Ansiedade')||/ansied|preocup|aperto/.test(texto))frases.push('Talvez ajude diminuir o ritmo por um instante. Você pode apoiar os pés no chão e escolher apenas o próximo passo possível.','Você não precisa resolver todas as preocupações agora. Experimente nomear uma coisa que está sob seu controle neste momento.');if(sent.has('Cansaço')||sent.has('Sobrecarga'))frases.push('Seu cansaço merece espaço. Se for possível, reduza uma exigência agora e deixe o restante para depois.','Quando tudo pesa ao mesmo tempo, escolher uma pausa pequena também é cuidado.');if(sent.has('Tristeza'))frases.push('Você não precisa apressar essa tristeza nem explicá-la perfeitamente. Pode apenas reconhecer que este momento está difícil.');if(sent.has('Confusão'))frases.push('Não saber organizar o que aconteceu é uma resposta possível. Comece pelo fato mais simples de que você se lembra.');if(sent.has('Medo'))frases.push('Perceba onde você está agora e procure um sinal concreto de segurança ao seu redor. Se não estiver em segurança, use as opções de ajuda humana.');if(alta)frases.push('A intensidade parece alta. Tente ficar perto de alguém de confiança ou acessar o SOS se houver risco imediato.');if(p.conforta)frases.push(p.conforta);if(p.resposta==='escuta')frases.push('Você pode colocar para fora o que aconteceu sem precisar encontrar uma solução agora.');if(p.orientacao==='uma-coisa'||p.orientacao==='instrucoes')frases.push('Vamos por partes: primeiro cuide do que é mais urgente e deixe o restante para um momento com mais fôlego.');if(p.tom==='carinhosa')frases.push('Vá com delicadeza consigo neste momento. Você não precisa dar conta de tudo de uma vez.');if(p.tom==='direta')frases.push('Escolha uma ação pequena e possível para os próximos cinco minutos.');if(!frases.length)frases=['Você não precisa organizar tudo agora. Escolha apenas o próximo passo possível.','Se quiser, comece descrevendo apenas o que aconteceu, sem julgar sua reação.'];const evitadas=new Set(estado.feedbackApoio.filter(x=>x.avaliacao!=='ajudou').map(x=>x.frase));const recentes=new Set(estado.mensagensRecentes.slice(-3));const ajudaram=new Set(estado.feedbackApoio.filter(x=>x.avaliacao==='ajudou').map(x=>x.frase));frases.sort((a,b)=>Number(ajudaram.has(b))-Number(ajudaram.has(a)));return frases.find(f=>!evitadas.has(f)&&!recentes.has(f))||frases.find(f=>!evitadas.has(f))||'Considere respirar no seu ritmo ou procurar alguém de confiança. Você decide o próximo passo.'}
function mostrarFrase(){const frase=escolherFrase(),temContexto=Boolean(contextoApoio()||estado.perfil);$('#frase-personalizada').textContent=frase;$('#contexto-frase').textContent=temContexto?'Escolhida localmente a partir do seu registro e das suas preferências.':'Ainda há poucas informações; esta é uma mensagem de apoio geral.';estado.mensagensRecentes.push(frase);estado.mensagensRecentes=estado.mensagensRecentes.slice(-5);$('#status-frase').textContent='';return frase}
async function avaliarFrase(avaliacao){const frase=$('#frase-personalizada').textContent;const item={id:idSeguro(),frase,avaliacao,createdAt:new Date().toISOString()};try{await armazenamento.salvarFeedbackApoio(item);estado.feedbackApoio.push(item);$('#status-frase').textContent=avaliacao==='ajudou'?'Preferência guardada somente neste aparelho.':'Entendido. Vou evitar mensagens semelhantes.';if(avaliacao!=='ajudou')mostrarFrase()}catch{$('#status-frase').textContent='Não foi possível guardar essa preferência agora.'}}

function criarOpcaoEmocao(nome,personalizada=false){const label=document.createElement('label'),input=document.createElement('input'),span=document.createElement('span');input.type='checkbox';input.name='sentimento';input.value=nome;input.dataset.personalizada=personalizada?'true':'false';span.textContent=nome;label.append(input,span);return label}
function localizarEmocaoInput(nome){const procurado=String(nome||'').toLocaleLowerCase('pt-BR');return $$('input[name="sentimento"]').find(x=>x.value.toLocaleLowerCase('pt-BR')===procurado)}
function prepararEmocoes(){
  const raiz=$('#grupos-emocoes'),seletor=$('#explicar-emocao');raiz.replaceChildren();
  emocoes.grupos.forEach((grupo,indice)=>{const secao=document.createElement('section');secao.className='grupo-emocoes';const titulo=document.createElement('h3');titulo.textContent=grupo.titulo;const lista=document.createElement('div');lista.className='sentimentos';grupo.emocoes.forEach(nome=>{lista.append(criarOpcaoEmocao(nome));const opcao=document.createElement('option');opcao.value=nome;opcao.textContent=nome;seletor.append(opcao)});secao.append(titulo,lista);if(indice>0)secao.classList.add('grupo-emocoes-secundario');raiz.append(secao)});
}
function adicionarEmocaoPersonalizada(nome,marcar=true){const valor=String(nome||'').trim().replace(/\s+/g,' ').slice(0,40);if(!valor)return null;let input=localizarEmocaoInput(valor);if(!input){const opcao=criarOpcaoEmocao(valor,true);$('#emocoes-personalizadas').append(opcao);input=$('input',opcao)}if(marcar){input.checked=true;input.dispatchEvent(new Event('change',{bubbles:true}))}return input}
function intensidadesEmocoesSelecionadas(){return Object.fromEntries($$('#intensidades-emocoes select').filter(x=>x.value!=='').map(x=>[x.dataset.emocao,Number(x.value)]))}
function atualizarIntensidadesEmocoes(valores={}){const raiz=$('#intensidades-emocoes'),anteriores={...intensidadesEmocoesSelecionadas(),...valores},selecionadas=sentimentosSelecionados();raiz.replaceChildren();if(!selecionadas.length)return;const titulo=document.createElement('p');titulo.className='ajuda';titulo.textContent='Intensidade por emoção (opcional):';raiz.append(titulo);selecionadas.forEach(nome=>{const label=document.createElement('label'),span=document.createElement('span'),select=document.createElement('select');span.textContent=nome;select.dataset.emocao=nome;select.setAttribute('aria-label',`Intensidade de ${nome}`);select.append(new Option('Não informada',''));for(let i=0;i<=10;i++)select.append(new Option(String(i),String(i)));if(Number.isInteger(anteriores[nome]))select.value=String(anteriores[nome]);label.append(span,select);raiz.append(label)})}
function selecionarEmocao(nome,origem='manual'){const input=localizarEmocaoInput(nome)||adicionarEmocaoPersonalizada(nome,false);if(input&&!input.checked){input.checked=true;if(origem==='sugestao')input.dataset.selecionadaPorSugestao='true';input.dispatchEvent(new Event('change',{bubbles:true}))}return input}
function registrarRespostaSugestao(nome,response){const anterior=estado.sugestoesEmocoesFormulario.find(x=>x.name===nome),input=localizarEmocaoInput(nome);estado.sugestoesEmocoesFormulario=estado.sugestoesEmocoesFormulario.filter(x=>x.name!==nome);estado.sugestoesEmocoesFormulario.push({name:nome,response});if(response==='sim'||response==='um-pouco')selecionarEmocao(nome,'sugestao');else if(response==='nao'&&anterior&&input?.dataset.selecionadaPorSugestao==='true'){input.checked=false;delete input.dataset.selecionadaPorSugestao;input.dispatchEvent(new Event('change',{bubbles:true}))}renderizarSugestoes(estado.ultimasSugestoes||[])}
function renderizarSugestoes(sugestoes){const alvo=$('#mensagem-sugestao');alvo.replaceChildren();if(!sugestoes.length){const p=document.createElement('p');p.className='ajuda';p.textContent='Não encontrei sugestões claras. Você pode escolher uma emoção, escrever outra ou deixar sem resposta.';alvo.append(p);return}const intro=document.createElement('p');intro.textContent='Talvez seu relato esteja relacionado a estas emoções. Alguma combina com o que você sente agora?';alvo.append(intro);sugestoes.forEach(s=>{const resposta=estado.sugestoesEmocoesFormulario.find(x=>x.name===s.nome),card=document.createElement('article');card.className='sugestao-emocao';const titulo=document.createElement('strong');titulo.textContent=s.nome;const motivo=document.createElement('p');motivo.textContent=`A sugestão apareceu por ${s.motivo}. Isso é apenas uma possibilidade local.`;const acoes=document.createElement('div');acoes.className='acoes-sugestao';[['sim','Sim'],['um-pouco','Um pouco'],['nao','Não']].forEach(([valor,texto])=>{const botao=document.createElement('button');botao.type='button';botao.className=resposta?.response===valor?'botao-primario':'botao-secundario';botao.textContent=texto;botao.addEventListener('click',()=>registrarRespostaSugestao(s.nome,valor));acoes.append(botao)});card.append(titulo,motivo,acoes);alvo.append(card)});const gerais=document.createElement('div');gerais.className='acoes-sugestao';const outras=document.createElement('button');outras.type='button';outras.className='botao-link';outras.textContent='Mostrar outras';outras.addEventListener('click',()=>{estado.deslocamentoSugestoes+=3;sugerir()});const naoSei=document.createElement('button');naoSei.type='button';naoSei.className='botao-link';naoSei.textContent='Não sei identificar';naoSei.addEventListener('click',()=>{selecionarEmocao('Não sei identificar');estado.sugestoesEmocoesFormulario.push({name:'Não sei identificar',response:'nao-sei'});alvo.replaceChildren(document.createTextNode('Tudo bem não identificar agora. Essa opção foi adicionada e pode ser removida antes de salvar.'))});gerais.append(outras,naoSei);alvo.append(gerais)}

function limparFormulario() {
  $('#form-diario').reset(); $$('input[name="sentimento"]').forEach(x=>delete x.dataset.selecionadaPorSugestao);$$('#emocoes-personalizadas label').forEach(x=>x.remove()); estado.sugestoesEmocoesFormulario=[];estado.deslocamentoSugestoes=0;estado.ultimasSugestoes=[];atualizarIntensidadesEmocoes();$('#registro-id').value = ''; $('#valor-intensidade').textContent = '5'; $('#intensidade-registro').disabled = false; $('#status-edicao').hidden = true; $('#cancelar-edicao').hidden = true; $('#salvar-registro').textContent = 'Salvar no meu aparelho'; $('#mensagem-sugestao').replaceChildren(); limparAudioPendente();
}
function criarVersaoHistorico(registro){return{title:registro.title,feelings:[...sentimentosDoRegistro(registro)],feeling:registro.feeling||'',emotionIntensities:{...(registro.emotionIntensities||{})},emotionSuggestions:(registro.emotionSuggestions||[]).map(x=>({...x})),intensity:registro.intensity,text:registro.text,helped:registro.helped,worsened:registro.worsened,transcription:registro.transcription||'',audioDuration:registro.audioDuration??null,dataRelatada:registro.dataRelatada||null,strategies:[...(registro.strategies||[])],postCrisis:registro.postCrisis?{...registro.postCrisis}:null,savedAt:registro.updatedAt||registro.createdAt}}
function dataRelatadaNaEdicao(anterior,texto){const extraida=extrairDataRelatada(texto);return anterior&&texto===String(anterior.text||'').trim()?(anterior.dataRelatada??extraida):extraida}
async function salvarRegistro(evento) {
  evento.preventDefault(); const texto = $('#texto-registro').value.trim();
  if(estado.audioCarregando){$('#status-audio').textContent='Aguarde a verificação do áudio atual antes de salvar.';return $('#status-audio').focus?.()}
  if(estado.controladorAudio?.estaAtivo()){$('#status-audio').textContent='Pare a gravação e ouça a prévia antes de salvar o diário.';$('#status-audio').classList.add('erro');return $('#parar-audio').focus()}
  if(!temConteudoRegistro(texto,{pendente:Boolean(estado.audioPendente),existente:estado.audioOriginalExiste||(estado.audioErroCarregamento&&Boolean($('#registro-id').value)),remover:estado.removerAudio})){$('#status-audio').textContent='Escreva algo ou grave um áudio antes de salvar.';$('#status-audio').classList.add('erro');return $('#texto-registro').focus()}
  if (!estado.armazenamentoPronto) return status('Aguarde enquanto preparamos o armazenamento local.', true);
  const agora = new Date().toISOString(), id = $('#registro-id').value, indice = estado.registros.findIndex(r => r.id === id), anterior = indice >= 0 ? estado.registros[indice] : null;
  const feelings=sentimentosSelecionados();
  const acaoAudio=estado.audioErroCarregamento?'manter':decidirMutacaoAudio({pendente:Boolean(estado.audioPendente),existente:estado.audioOriginalExiste,remover:estado.removerAudio}),duracaoPlanejada=estado.audioErroCarregamento?(anterior?.audioDuration??null):acaoAudio==='substituir'?estado.audioDuracao:acaoAudio==='remover'?null:estado.audioOriginalExiste?(estado.audioOriginalDuracao??anterior?.audioDuration??null):null;
  const dados = { title: $('#titulo-registro').value.trim() || gerarTitulo(texto, agora), feelings, feeling: feelings[0]||'', emotionIntensities:intensidadesEmocoesSelecionadas(), emotionSuggestions:[...estado.sugestoesEmocoesFormulario], intensity: $('#intensidade-incerta').checked ? null : Number($('#intensidade-registro').value), text: texto, helped: $('#ajudou-registro').value.trim(), worsened: $('#piorou-registro').value.trim(), transcription:anterior?.transcription||'', audioDuration:duracaoPlanejada, dataRelatada:dataRelatadaNaEdicao(anterior,texto) };
  const assinaturaAtual=assinaturaRegistroSemAudio(dados),retrySemMudancas=indice>=0&&estado.audioRetryRegistroId===id&&estado.audioRetryAssinatura===assinaturaAtual,retryAcaoAtual=estado.audioRetryRegistroId===id?estado.audioRetryAcao:null;let registro;
  if (indice >= 0) {
    if(retrySemMudancas)registro={...anterior,...dados,updatedAt:anterior.updatedAt,history:anterior.history};
    else{const versao = criarVersaoHistorico(anterior);registro = { ...anterior, ...dados, updatedAt: agora, history: [...anterior.history, versao] }}
  } else registro = { id: idSeguro(), ...dados, strategies: [], createdAt: agora, updatedAt: null, history: [] };
  const botao = $('#salvar-registro'); botao.disabled = true;
  try {
    let audioFalhou = false,erroAudio=null;
    try{await armazenamento.salvarRegistroComAudio(registro,{acao:acaoAudio,blob:estado.audioPendente})}
    catch(erro){
      if(acaoAudio==='manter')throw erro;
      erroAudio=erro;audioFalhou=true;
      if(!texto){$('#status-audio').textContent=mensagemFalhaAudioSalvamento(erro,acaoAudio);$('#status-audio').classList.add('erro');return}
      registro={...registro,audioDuration:estado.audioOriginalExiste?(estado.audioOriginalDuracao??anterior?.audioDuration??null):null};
      await armazenamento.salvar(registro);
    }
    if (indice >= 0) estado.registros[indice] = registro; else { estado.registros.unshift(registro); estado.selecionadosRelatorio.add(registro.id); }
    renderizar();mostrarFrase();
    if(audioFalhou){const remocaoPendente=acaoAudio==='remover';estado.audioRetryRegistroId=registro.id;estado.audioRetryAssinatura=assinaturaAtual;estado.audioRetryAcao=acaoAudio;$('#registro-id').value=registro.id;$('#status-edicao').hidden=false;$('#cancelar-edicao').hidden=false;$('#salvar-registro').textContent=remocaoPendente?'Tentar remover áudio':'Tentar salvar áudio e alterações';$('#status-audio').textContent=mensagemFalhaAudioSalvamento(erroAudio,acaoAudio);$('#status-audio').classList.add('erro');status(remocaoPendente?'O texto do diário foi salvo; o áudio anterior foi preservado porque não foi possível removê-lo.':'O texto do diário foi salvo no mesmo registro; o áudio ainda não foi armazenado.',true);return}
    const audioNaoVerificado=estado.audioErroCarregamento;limparFormulario();status(audioNaoVerificado?'Texto salvo no mesmo registro. O áudio local foi mantido sem alteração, embora não tenha sido possível abri-lo agora.':retrySemMudancas&&retryAcaoAtual==='remover'?'Áudio removido do mesmo registro; nenhuma versão extra foi criada.':retrySemMudancas&&retryAcaoAtual==='manter'?'Texto já estava salvo; o áudio anterior foi mantido.':retrySemMudancas?'Áudio salvo no mesmo registro; nenhuma versão extra foi criada.':indice >= 0 ? 'Alterações salvas no mesmo registro. Os campos anteriores foram guardados no histórico.' : 'Registro salvo neste aparelho.');
  } catch (erro) { informarFalha(erro); }
  finally { botao.disabled = false; }
}
async function editar(id) {
  const r = estado.registros.find(x => x.id === id); if (!r) return;
  if((estado.controladorAudio?.estaAtivo()||estado.audioPendente)&&!confirm('Iniciar esta edição descartará a gravação que ainda não foi salva. Deseja continuar?'))return;
  limparAudioPendente();
  $('#mensagem-sugestao').replaceChildren();
  $('#registro-id').value = r.id; $('#titulo-registro').value = r.title; $('#texto-registro').value = r.text; $('#ajudou-registro').value = r.helped; $('#piorou-registro').value = r.worsened;
  $$('#emocoes-personalizadas label').forEach(x=>x.remove());$$('input[name="sentimento"]').forEach(x=>{x.checked=false;delete x.dataset.selecionadaPorSugestao});const intensidadesAtuais={};sentimentosDoRegistro(r).forEach(nome=>{const input=localizarEmocaoInput(nome)||adicionarEmocaoPersonalizada(nome,false);if(input){input.checked=true;const valor=Object.entries(r.emotionIntensities||{}).find(([chave])=>chave.toLocaleLowerCase('pt-BR')===nome.toLocaleLowerCase('pt-BR'))?.[1];if(Number.isInteger(valor))intensidadesAtuais[input.value]=valor}});atualizarIntensidadesEmocoes(intensidadesAtuais);estado.sugestoesEmocoesFormulario=[...(r.emotionSuggestions||[])];estado.deslocamentoSugestoes=0;
  $('#intensidade-incerta').checked = r.intensity === null; $('#intensidade-registro').disabled = r.intensity === null; $('#intensidade-registro').value = r.intensity ?? 5; $('#valor-intensidade').textContent = r.intensity ?? '—'; $('#status-edicao').hidden = false; $('#cancelar-edicao').hidden = false; $('#salvar-registro').textContent = 'Salvar alterações'; $('#form-diario').scrollIntoView({ behavior: movimento(), block: 'start' }); $('#titulo-registro').focus({ preventScroll: true });
  await carregarAudioEdicao(r);
}
async function excluir(id) {
  const r = estado.registros.find(x => x.id === id); if (!r || !confirm(`Excluir definitivamente “${r.title}” e todo o histórico deste registro?\n\nCancelar mantém todos os dados. OK confirma a exclusão.`)) return;
  try { await armazenamento.excluir(id); estado.registros = estado.registros.filter(x => x.id !== id); estado.selecionadosRelatorio.delete(id); if ($('#registro-id').value === id) limparFormulario(); renderizar(); status('Registro excluído deste aparelho.'); }
  catch (erro) { informarFalha(erro); }
}
function filtros() { return { busca: $('#pesquisa').value.trim().toLocaleLowerCase('pt-BR'), sentimento: $('#filtro-sentimento').value, data: $('#filtro-data').value }; }
function registrosVisiveis() {
  const f = filtros(); return [...estado.registros].filter(r => (!f.busca || [r.title, r.text, r.helped, r.worsened, r.transcription, ...sentimentosDoRegistro(r)].join(' ').toLocaleLowerCase('pt-BR').includes(f.busca)) && (!f.sentimento || sentimentosDoRegistro(r).includes(f.sentimento)) && (!f.data || dataLocalISO(r.createdAt) === f.data)).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
function renderizar() {
  revogarUrlsAudioRegistros();const lista = $('#lista-registros'); lista.replaceChildren(); $('#contador-registros').textContent = `${estado.registros.length} ${estado.registros.length === 1 ? 'registro' : 'registros'}`;
  const visiveis = registrosVisiveis(); $('#sem-resultados').hidden = visiveis.length > 0;
  visiveis.forEach(r => {
    const frag = $('#modelo-registro').content.cloneNode(true), card = $('.card-registro', frag); card.dataset.id = r.id;
    const sentimentosTexto=textoSentimentos(r),resumo=r.text.replace(/\s+/g,' ').trim();$('.registro-titulo', frag).textContent = r.title; $('.registro-resumo',frag).textContent=`${sentimentosTexto} • ${r.intensity===null?'intensidade não informada':`intensidade ${r.intensity}/10`} • ${formatarData(r.createdAt)}`;$('.registro-data', frag).textContent = `Data de registro: ${formatarData(r.createdAt)}${r.dataRelatada?` · Data relatada: ${new Intl.DateTimeFormat('pt-BR',{timeZone:'UTC'}).format(new Date(`${r.dataRelatada}T00:00:00Z`))}`:''}`; $('.registro-intensidade', frag).textContent = r.intensity === null ? 'Intensidade: não sei' : `Intensidade: ${r.intensity}/10`; $('.registro-sentimento', frag).textContent = `Emoções: ${sentimentosTexto}`; $('.registro-texto-resumo',frag).textContent=resumo?`${resumo.slice(0,140)}${resumo.length>140?'…':''}`:'Registro sem texto escrito.';$('.registro-texto', frag).textContent = r.text||'Sem texto escrito.'; const seletor=$('.selecionar-registro', frag);seletor.value=r.id;seletor.checked=estado.selecionadosRelatorio.has(r.id);if(r.transcription)$('.registro-transcricao',frag).textContent=`Transcrição legada preservada: ${r.transcription}`;else $('.registro-transcricao',frag).remove();
    const detalhes = $('.detalhes-registro', frag);const intensidades=Object.entries(r.emotionIntensities||{});if(intensidades.length){const p=document.createElement('p');p.textContent=`Intensidades por emoção: ${intensidades.map(([nome,valor])=>`${nome} ${valor}/10`).join('; ')}`;detalhes.append(p)} if (r.helped) { const p = document.createElement('p'); p.textContent = `O que ajudou: ${r.helped}`; detalhes.append(p); } if (r.worsened) { const p = document.createElement('p'); p.textContent = `O que piorou: ${r.worsened}`; detalhes.append(p); }
    if (r.postCrisis) { const p = document.createElement('p'); p.textContent = 'Tipo: registro pós-crise'; detalhes.prepend(p); $('.editar-registro', frag).remove(); }
    const ed = $('.registro-edicao', frag); if (r.updatedAt) ed.textContent = `Editado em ${formatarData(r.updatedAt)} · ${r.history.length} ${r.history.length===1?'versão anterior':'versões anteriores'}`; else ed.remove();
    card.dataset.audioCarregado='false';lista.append(frag);
  });
  renderizarSelecaoRelatorio();
  atualizarFiltroEmocoes();
}

function atualizarFiltroEmocoes(){const seletor=$('#filtro-sentimento'),atual=seletor.value,valores=[...new Set([...emocoes.todas(),...estado.registros.flatMap(sentimentosDoRegistro)])].sort((a,b)=>a.localeCompare(b,'pt-BR'));seletor.replaceChildren(new Option('Todos',''));valores.forEach(v=>seletor.append(new Option(v,v)));seletor.value=valores.includes(atual)?atual:''}

function prepararSelecaoRelatorio(){const ajuda=$('#form-relatorio .ajuda');ajuda.textContent='O relatório resume os registros por temas identificados e não reproduz o diário completo. Revise exatamente quais registros serão incluídos.';const caixa=document.createElement('fieldset');caixa.innerHTML='<legend>Registros incluídos</legend><div id="selecao-relatorio" class="selecao-relatorio"></div><p class="ajuda">Desmarque o que não deseja compartilhar. A seleção respeita também o período informado.</p>';ajuda.before(caixa)}
function preencherNomeRelatorio(){const nome=estado.perfil?.nome?.trim()||'';$('#relatorio-nome').value=nome;$('#aviso-nome-relatorio').hidden=Boolean(nome)}
function renderizarSelecaoRelatorio(){const lista=$('#selecao-relatorio');if(!lista)return;lista.replaceChildren();if(!estado.registros.length){lista.textContent='Nenhum registro disponível.';return}[...estado.registros].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).forEach(r=>{const label=document.createElement('label');label.className='checkbox';const input=document.createElement('input');input.type='checkbox';input.value=r.id;input.checked=estado.selecionadosRelatorio.has(r.id);input.addEventListener('change',()=>alternarSelecaoRelatorio(r.id,input.checked));label.append(input,document.createTextNode(` ${new Intl.DateTimeFormat('pt-BR').format(new Date(r.createdAt))} — ${r.title}`));lista.append(label)})}
function alternarSelecaoRelatorio(id,marcado){marcado?estado.selecionadosRelatorio.add(id):estado.selecionadosRelatorio.delete(id);$$(`.selecionar-registro[value="${CSS.escape(id)}"]`).forEach(x=>x.checked=marcado);$$(`#selecao-relatorio input[value="${CSS.escape(id)}"]`).forEach(x=>x.checked=marcado)}
function revogarUrlsAudioRegistros(){if(estado.playerAtivo&&estado.urlsAudioRegistros.has(estado.playerAtivo.src)){try{estado.playerAtivo.pause()}catch{}estado.playerAtivo=null}estado.urlsAudioRegistros.forEach(url=>URL.revokeObjectURL(url));estado.urlsAudioRegistros.clear()}
async function carregarAudioRegistro(registro, card){if(card.dataset.audioCarregado!=='false')return;card.dataset.audioCarregado='carregando';try{const item=await armazenamento.buscarAudioDiario(registro.id);if(!item?.blob||item.blob.size<=0||!card.isConnected){if(card.isConnected)card.dataset.audioCarregado='true';return}const url=URL.createObjectURL(item.blob);if(!card.isConnected){URL.revokeObjectURL(url);return}estado.urlsAudioRegistros.add(url);const player=document.createElement('audio');player.controls=true;player.preload='metadata';player.src=url;configurarPlayerExclusivo(player,`Áudio local do registro ${registro.title}`);const titulo=document.createElement('p');titulo.className='ajuda';titulo.textContent=Number.isFinite(registro.audioDuration)?`Áudio local deste registro · ${audioLocal.formatarDuracao(registro.audioDuration)}`:'Áudio local deste registro:';const erro=document.createElement('p');erro.className='status erro';erro.hidden=true;erro.setAttribute('role','status');player.addEventListener('error',()=>{erro.textContent='Não foi possível reproduzir este áudio neste navegador.';erro.hidden=false});$('.registro-audio',card).append(titulo,player,erro);card.dataset.audioCarregado='true'}catch(e){const alvo=$('.registro-audio',card);if(alvo&&card.isConnected){const erro=document.createElement('p');erro.className='status erro';erro.setAttribute('role','status');erro.textContent='O áudio local deste registro não pôde ser aberto.';alvo.append(erro);card.dataset.audioCarregado='true'}}}
function sugerir() {
  const texto=$('#texto-registro').value;if(!texto.trim()){const alvo=$('#mensagem-sugestao');alvo.replaceChildren();alvo.textContent='Escreva um pouco primeiro.';return}const sugestoes=emocoes.sugerir(texto,{limite:3,deslocamento:estado.deslocamentoSugestoes});if(!sugestoes.length&&estado.deslocamentoSugestoes){estado.deslocamentoSugestoes=0;estado.ultimasSugestoes=emocoes.sugerir(texto,{limite:3})}else estado.ultimasSugestoes=sugestoes;renderizarSugestoes(estado.ultimasSugestoes)
}

async function baixarBackup() {
  try {
    const registros = await armazenamento.buscarTodos();
    const planoSeguranca = await armazenamento.buscarPlanoSeguranca();
    const caixa = await armazenamento.buscarCaixaAcolhimento(), comfortBox = caixa ? { mensagem:caixa.mensagem, funciona:caixa.funciona, lembranca:caixa.lembranca, exercicio:caixa.exercicio, updatedAt:caixa.updatedAt } : null;
    if (!registros.length && !planoSeguranca && !caixa) return alert('Ainda não há dados para o backup.');
    const blob = new Blob([JSON.stringify({ app: 'Porto Seguro', version: VERSAO, schemaVersion: 3, createdAt: new Date().toISOString(), entries: registros, safetyPlan: planoSeguranca, comfortBox }, null, 2)], { type: 'application/json' }), a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `porto-seguro-backup-${new Date().toISOString().slice(0,10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 0); localStorage.setItem(CHAVE_BACKUP_RECENTE,new Date().toISOString()); status('Backup baixado. Fotos e áudios permanecem somente neste aparelho.');
  } catch (erro) { informarFalha(erro); }
}
function lerBackup(evento) {
  const arquivo = evento.target.files[0]; evento.target.value = ''; if (!arquivo || arquivo.size > 10_000_000) return status('Arquivo ausente ou maior que 10 MB.', true);
  const leitor = new FileReader(); leitor.onload = () => { try { const b = JSON.parse(leitor.result); if (b.app !== 'Porto Seguro' || !Array.isArray(b.entries)) throw Error('Formato não reconhecido.'); const validos = b.entries.map(normalizarRegistro).filter(Boolean).map(registro=>({...registro,audioDuration:null})); if (validos.length !== b.entries.length || (!validos.length && !b.safetyPlan && !b.comfortBox)) throw Error('Não há dados válidos no arquivo.'); const plano = b.safetyPlan ? normalizarPlano(b.safetyPlan) : null; const caixa=b.comfortBox&&typeof b.comfortBox==='object'?{mensagem:String(b.comfortBox.mensagem||''),funciona:String(b.comfortBox.funciona||''),lembranca:String(b.comfortBox.lembranca||''),exercicio:String(b.comfortBox.exercicio||''),updatedAt:dataValida(b.comfortBox.updatedAt)?b.comfortBox.updatedAt:new Date().toISOString()}:null; estado.backup = { registros: validos, plano, caixa }; $('#resumo-backup').textContent = `${validos.length} registro(s) válido(s)${plano ? ', um plano pessoal' : ''}${caixa?', textos da caixa de acolhimento':''}. Fotos e áudios não fazem parte do arquivo.`; abrirModal($('#tela-restauracao')); } catch (e) { status(`Não foi possível restaurar: ${e.message}`, true); } }; leitor.onerror = () => status('Não foi possível ler o arquivo.', true); leitor.readAsText(arquivo);
}
function camposBackupMudaram(atual,resultado,campos){return Boolean(atual&&campos.some(campo=>String(atual[campo]||'')!==String(resultado[campo]||'')))}
function mesclarPlanoBackup(atual,recebido,substituir=false){
  if(!recebido)return atual||null;
  const mesclado=substituir||!atual?{...recebido,id:'plano-pessoal'}:{...recebido,...atual,id:'plano-pessoal'};
  if(!substituir&&atual)CAMPOS_PLANO.forEach(campo=>{mesclado[campo]=String(atual[campo]||recebido[campo]||'')});
  mesclado.updatedAt=camposBackupMudaram(atual,mesclado,CAMPOS_PLANO)?new Date().toISOString():(atual?.updatedAt||recebido.updatedAt||new Date().toISOString());
  return mesclado;
}
function mesclarCaixaBackup(atual,recebida,substituir=false){
  if(!recebida)return atual||null;
  const campos=['mensagem','funciona','lembranca','exercicio'],mesclada=substituir||!atual?{...(atual||{}),...recebida,id:'minha-caixa'}:{...recebida,...atual,id:'minha-caixa'};
  if(!substituir&&atual)campos.forEach(campo=>{mesclada[campo]=String(atual[campo]||recebida[campo]||'')});
  mesclada.photo=atual?.photo||null;mesclada.audio=atual?.audio||null;
  mesclada.updatedAt=camposBackupMudaram(atual,mesclada,campos)?new Date().toISOString():(atual?.updatedAt||recebida.updatedAt||new Date().toISOString());
  return mesclada;
}
function prepararRegistrosBackup(registros,substituir,restauradoEm=new Date().toISOString()){return substituir?registros.map(registro=>({...registro,updatedAt:restauradoEm})):registros}
function formularioDiarioTemRascunho(){return Boolean($('#registro-id').value||estado.audioPendente||estado.controladorAudio?.estaAtivo()||['titulo-registro','texto-registro','ajudou-registro','piorou-registro'].some(id=>$('#'+id).value.trim())||$$('input[name="sentimento"]:checked').length||$('#intensidade-incerta').checked||$('#intensidade-registro').value!=='5')}
async function aplicarBackup(substituir) {
  if (!estado.backup) return;const temRascunho=formularioDiarioTemRascunho();if(substituir&&!confirm(`Isso substituirá todos os registros atuais e removerá os áudios locais do diário, pois o backup JSON não contém esses arquivos.${temRascunho?' O rascunho ou edição aberto também será descartado.':''} Deseja continuar?`))return;if(!substituir&&temRascunho&&!confirm('Mesclar o backup fechará a edição ou rascunho aberto e descartará somente o que ainda não foi salvo. Deseja continuar?'))return;
  if(estado.controladorAudio?.estaAtivo())estado.controladorAudio.descartar();
  try {
    const dados={registros:prepararRegistrosBackup(estado.backup.registros,substituir)};
    if(estado.backup.plano){const atual=await armazenamento.buscarPlanoSeguranca();dados.plano=mesclarPlanoBackup(atual,estado.backup.plano,substituir)}
    if(estado.backup.caixa){const atual=await armazenamento.buscarCaixaAcolhimento();dados.caixa=mesclarCaixaBackup(atual,estado.backup.caixa,substituir)}
    await armazenamento.importarBackup(dados, substituir);
    if(!await recarregarEstadoDoArmazenamento())return;
    limparFormulario();fecharModal($('#tela-restauracao')); renderizar(); status(substituir?'Backup restaurado. Registros anteriores e seus áudios locais foram substituídos.':'Backup mesclado com os registros atuais; áudios locais existentes foram preservados.'); estado.backup = null;
  } catch (erro) { informarFalha(erro); }
}

function imprimirRegistros(lista, titulo) {
  const janela = open('', '_blank'); if (!janela) return status('Permita a janela de impressão no navegador.', true); janela.opener = null;
  const escapar = s => String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  janela.document.write(`<!doctype html><meta charset="utf-8"><title>${escapar(titulo)}</title><style>body{font:16px/1.5 Arial;max-width:800px;margin:40px auto;color:#302b45}article{border-bottom:1px solid #ccc;padding:16px 0;white-space:pre-wrap}small{color:#655f77}@media print{body{margin:0}}</style><h1>${escapar(titulo)}</h1>${lista.map(r => `<article><h2>${escapar(r.title)}</h2><small>${escapar(formatarData(r.createdAt))} · ${escapar(textoSentimentos(r))} · Intensidade ${r.intensity ?? 'não informada'}</small><p>${escapar(r.text||'Sem texto escrito.')}</p>${r.helped ? `<p><b>O que ajudou:</b> ${escapar(r.helped)}</p>` : ''}${r.worsened ? `<p><b>O que piorou:</b> ${escapar(r.worsened)}</p>` : ''}</article>`).join('')}<script>onload=()=>print()<\/script>`); janela.document.close();
}
function imprimirPlano() {
  const plano = planoDoFormulario();
  if (!CAMPOS_PLANO.some(campo => plano[campo])) { $('#status-plano').textContent = 'Preencha o plano antes de imprimir.'; return; }
  const janela = open('', '_blank'); if (!janela) { $('#status-plano').textContent = 'Permita a janela de impressão no navegador.'; return; }
  janela.opener = null; const escapar = s => String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const titulos = { sinais:'Sinais de alerta', gatilhos:'Gatilhos que reconheço', ajuda:'O que costuma me ajudar', piora:'O que costuma piorar', lugares:'Lugares seguros', contatos:'Pessoas e contatos de confiança', profissionais:'Profissionais e serviços', passos:'Passos que gostaria de seguir' };
  janela.document.write(`<!doctype html><meta charset="utf-8"><title>Meu plano pessoal de segurança</title><style>body{font:16px/1.5 Arial;max-width:800px;margin:40px auto;color:#302b45}section{border-top:1px solid #ccc;padding:12px 0;white-space:pre-wrap}small{color:#655f77}@media print{body{margin:0}}</style><h1>Meu plano pessoal de segurança</h1><p><small>Porto Seguro · documento pessoal, não substitui atendimento profissional ou emergência.</small></p>${CAMPOS_PLANO.filter(campo=>plano[campo]).map(campo=>`<section><h2>${escapar(titulos[campo])}</h2><p>${escapar(plano[campo])}</p></section>`).join('')}<script>onload=()=>print()<\/script>`); janela.document.close();
}
function normalizarTexto(s){return String(s||'').toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{Diacritic}/gu,'')}
function registroTextoBusca(r){return [r.text,r.helped,r.worsened,r.postCrisis?.trigger,r.postCrisis?.notes].filter(Boolean).join(' ')}

const MAPA_MUDANCAS=[['Ansiedade',['ansied','ansiosa','ansioso','aperto no peito','preocup','nervos']],['Tristeza',['trist','chorei','chorando','vazio']],['Irritabilidade',['irrit','raiva','revolt']],['Confusão',['confus','nao sei','perdida','perdido']],['Alterações no sono',['insonia','nao consigo dormir','dormindo mal','pesadelo','acordo de madrugada','dormindo demais','durmo demais']],['Dificuldade de concentração',['concentr','esqueci','esquecendo','nao consigo pensar','lapso de memoria']],['Mudanças de comportamento',['me isolei','me isolando','parei de','deixei de','evitando','nao saio mais']],['Alterações perceptivas',['ouco vozes','vejo coisas','acho que estao me observando','alucina']],['Possíveis efeitos após mudança de medicação',['mudei a dose','troquei o remedio','troquei a medicacao','nova medicacao','ajustaram a medicacao','parei o remedio','esqueci de tomar o remedio']]];
const MAPA_GATILHOS=[['Conflitos familiares/conjugais',['marido','esposa','companheiro','companheira','namorado','namorada','brigou','briga','discussao','conflito']],['Falta de apoio',['sozinha','sozinho','ninguem me ajuda','nao tenho com quem']],['Sobrecarga',['sobrecarreg','nao dou conta','peso demais']],['Trabalho',['trabalho','emprego','chefe','demiss']],['Dependência financeira',['dependo dele','dependo dela','sem renda','sem emprego','financeir']],['Dor física',['dor ','doi ','doendo','machuc']],['Mudanças de rotina',['mudei de','nova rotina','mudou tudo']],['Sensação de abandono ou desvalorização',['abandon','nao me valorizam','invisivel']]];
const MAPA_ESTRATEGIAS=[['respiração',['respir']],['contagem',['conto','contar']],['estímulos táteis',['textura','tatil','tátil']],['música',['musica','música']],['escrita no diário',['escrevi','escrever','diario','diário','anotei']],['relaxamento',['relax']],['busca por companhia',['liguei para','chamei','pedi ajuda','fiquei perto de']],['distração ou atividade',['assisti','fui caminhar','sai para']]];
const MAPA_PROTECAO=[['Filhos',['filho','filha','filhos','filhas']],['Acompanhamento profissional',['terapia','psicolog','psiquiatra','consulta marcada']],['Projetos e planos futuros',['projeto','planejo','pretendo']],['Desejo de melhorar',['quero melhorar','quero mudar','quero sair dessa']],['Rede de apoio',['amiga','amigo','familia me apoia','minha mae','meu pai']],['Busca por atendimento',['procurei ajuda','marquei consulta','busquei atendimento']]];
const MAPA_IMPACTOS=[['Sono',['sono','dormir','insonia']],['Alimentação',['comer','alimentac','apetite']],['Rotina',['rotina']],['Trabalho',['trabalho','emprego']],['Estudo',['estud','faculdade','escola','prova']],['Relacionamento',['relacionamento','namoro','casamento']],['Cuidado com os filhos',['cuidar dos filhos','cuidar do filho','cuidar da filha']],['Autonomia',['nao consigo sair','dependo de','sozinha nao','sozinho nao']],['Autocuidado',['banho','higiene','me cuidar']]];
const MAPA_RISCO={pensamentosDeMorte:['quero morrer','nao quero viver','vontade de morrer','pensei em morrer','cansada de viver','cansado de viver','queria desaparecer','queria sumir','sumir de vez','melhor eu nao existir','nao existisse','nao existir mais','nao estar mais aqui','nao aguento mais viver','nao aguento mais essa vida','queria nunca ter nascido','mais facil se eu'],autolesao:['me cortar','me machucar','me cortei','me machuquei','autolesao'],medicacaoAlemPrescrito:['tomar todos os remedios','tomar a cartela toda','overdose','exagerar na medicacao','tomar mais remedio do que devia'],plano:['tenho um plano','ja decidi como','separei os remedios para','escrevi uma carta de despedida','marquei o dia'],intencao:['vou fazer isso','estou decidida a','estou decidido a','nao aguento mais e vou','desta vez vou ate o fim'],acessoAMeios:['tenho os remedios guardados','tenho uma arma','guardei as laminas'],atendimentoHospitalar:['pronto socorro','internacao','samu','hospital psiquiatrico','atendimento de emergencia']};

function tabularTemas(lista,mapa,camposTexto=registroTextoBusca){const total=lista.length,contagens=mapa.map(([categoria])=>({categoria,ids:new Set()}));lista.forEach(r=>{const texto=normalizarTexto(camposTexto(r));mapa.forEach(([,palavras],i)=>{if(palavras.some(p=>texto.includes(p)))contagens[i].ids.add(r.id)})});return contagens.filter(c=>c.ids.size>0).map(c=>({categoria:c.categoria,contagem:c.ids.size,total})).sort((a,b)=>b.contagem-a.contagem)}
function frasesTemas(temas){return temas.map(t=>`${t.categoria}: mencionado(a) em ${t.contagem} de ${t.total} registros selecionados.`)}

function registrosSelecionadosRelatorio(){const inicio=$('#relatorio-inicio').value,fim=$('#relatorio-fim').value,selecionados=estado.selecionadosRelatorio,incluirPos=$('#relatorio-incluir-pos-crise').checked;return estado.registros.filter(r=>{const data=dataLocalISO(r.createdAt);return(!inicio||data>=inicio)&&(!fim||data<=fim)&&selecionados.has(r.id)&&(incluirPos||!r.postCrisis)}).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt))}

function calcularPeriodo(lista){if(!lista.length)return'Período resumido: não foi possível calcular (nenhum registro selecionado).';const datas=lista.map(r=>Date.parse(r.createdAt)).filter(Number.isFinite);if(!datas.length)return'Período resumido: não foi possível calcular (registros sem data válida).';const fmtLocal=d=>new Intl.DateTimeFormat('pt-BR',{dateStyle:'short'}).format(d),fmtRelatada=d=>new Intl.DateTimeFormat('pt-BR',{timeZone:'UTC',dateStyle:'short'}).format(d),linhas=[`Período das datas de registro no aplicativo: ${fmtLocal(new Date(Math.min(...datas)))} a ${fmtLocal(new Date(Math.max(...datas)))}`],relatadas=lista.map(r=>r.dataRelatada||extrairDataRelatada(r.text)).filter(Boolean).map(d=>Date.parse(`${d}T00:00:00Z`)).filter(Number.isFinite);if(relatadas.length)linhas.push(`Datas relatadas explicitamente no início de ${relatadas.length} registro(s): ${fmtRelatada(new Date(Math.min(...relatadas)))} a ${fmtRelatada(new Date(Math.max(...relatadas)))}`);return linhas.join('\n')}

function calcularIntensidadeMedia(lista){const validos=lista.filter(r=>Number.isInteger(r.intensity));if(!validos.length)return'Intensidade não informada numericamente nos registros selecionados.';const media=validos.reduce((a,r)=>a+r.intensity,0)/validos.length,mediaTexto=media.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1});return`Intensidade informada em ${validos.length} dos ${lista.length} registros selecionados; média desses registros: ${mediaTexto}.`}

function identificacaoRelatorio(lista,profissionalTipo,profissionalNome){const pessoa=estado.perfil?.nome?.trim()||'não informado no Perfil de Acolhimento';return[`Pessoa acompanhada: ${pessoa}`,`Profissional destinatário: ${profissionalTipo}${profissionalNome?` — ${profissionalNome}`:''}`,calcularPeriodo(lista),`Quantidade de registros selecionados: ${lista.length}`,`Data de geração: ${formatarData(new Date().toISOString())}`,calcularIntensidadeMedia(lista)].join('\n')}

// Reproduz literalmente o que a pessoa escreveu no Perfil de Acolhimento —
// nunca sugere, confirma ou interpreta um diagnóstico.
function informacoesClinicasDeclaradas(){const diagnosticos=estado.perfil?.diagnosticos?.trim(),medicacoes=estado.perfil?.medicacoes?.trim();if(!diagnosticos&&!medicacoes)return'Nenhum diagnóstico ou medicação em uso foi informado no Perfil de Acolhimento.';const linhas=[];if(diagnosticos)linhas.push(`Diagnóstico(s) informado(s) pela pessoa: ${diagnosticos}`);if(medicacoes)linhas.push(`Medicação(ões) em uso informada(s) pela pessoa: ${medicacoes}`);return linhas.join('\n')}

function estadoAtual(lista){if(!lista.length)return'Não há registros suficientes para descrever o estado atual.';const maisRecente=[...lista].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))[0],intensidade=Number.isInteger(maisRecente.intensity)?`${maisRecente.intensity}/10`:'não informada',partes=[`Emoções mais recentes registradas: ${textoSentimentos(maisRecente)}.`,`Intensidade mais recente: ${intensidade}.`,`Registro de ${formatarData(maisRecente.createdAt)}.`],temasRecentes=tabularTemas([maisRecente],MAPA_MUDANCAS);if(temasRecentes.length)partes.push(`Temas identificados no registro mais recente: ${temasRecentes.map(t=>t.categoria.toLowerCase()).join(', ')}.`);return partes.join(' ')}
function resumoEmocoes(lista){const contagens=new Map();lista.forEach(r=>sentimentosDoRegistro(r).filter(x=>x!=='Ainda não sei dizer'&&x!=='Não sei identificar').forEach(nome=>contagens.set(nome,(contagens.get(nome)||0)+1)));const ordenadas=[...contagens].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'pt-BR'));if(!ordenadas.length)return'Não houve emoções nomeadas nos registros selecionados.';const principais=ordenadas.slice(0,2).map(([nome])=>nome.toLowerCase()),contagem=ordenadas.map(([nome,n])=>`${nome}: ${n} de ${lista.length}`).join('; ');return `Nos registros selecionados, ${juntarLista(principais)} ${principais.length>1?'aparecem':'aparece'} entre as emoções mais registradas. Contagens descritivas: ${contagem}. A frequência não constitui diagnóstico nem determina relação de causa e efeito.`}

function mudancasPercebidas(lista){const temas=tabularTemas(lista,MAPA_MUDANCAS);if(!temas.length)return'Não foram identificados padrões recorrentes claros nos registros selecionados.';return frasesTemas(temas).join(' ')+' Estas observações não implicam relação de causa e efeito nem substituem avaliação profissional.'}

function gatilhosContextos(lista){const linhas=frasesTemas(tabularTemas(lista,MAPA_GATILHOS)),gatilhosPos={};lista.forEach(r=>{const g=r.postCrisis?.trigger?.trim();if(g)gatilhosPos[g]=(gatilhosPos[g]||0)+1});const posOrdenado=Object.entries(gatilhosPos).sort((a,b)=>b[1]-a[1]);if(posOrdenado.length)linhas.push(`Gatilhos informados em registros pós-crise: ${posOrdenado.map(([g,n])=>`${g} (${n})`).join('; ')}.`);return linhas.length?linhas.join(' '):'Os registros não indicam gatilhos ou contextos recorrentes claros.'}

function juntarLista(itens){if(itens.length<2)return itens[0]||'';return `${itens.slice(0,-1).join(', ')} e ${itens.at(-1)}`}
function estrategiasUtilizadas(lista){const textoEstrategias=lista.map(r=>[r.helped,...(r.strategies||[]),r.postCrisis?.strategy].filter(Boolean).join(' ')).join(' '),normalizado=normalizarTexto(textoEstrategias),temas=MAPA_ESTRATEGIAS.filter(([,palavras])=>palavras.some(p=>normalizado.includes(normalizarTexto(p)))).map(([categoria])=>categoria),semEstrategia=/(^|[;,\n]\s*)nada(?:\s|[;,.]|$)|nenhuma estrat[eé]gia/i.test(textoEstrategias),partes=[];if(temas.length)partes.push(`A pessoa relata utilizar ${juntarLista(temas)} em alguns momentos.`);if(semEstrategia)partes.push('Em outros episódios, relata não conseguir utilizar nenhuma estratégia específica.');return partes.join(' ')||'Os registros não informam claramente estratégias utilizadas.'}

function fatoresProtecao(lista){const temas=tabularTemas(lista,MAPA_PROTECAO);if(!temas.length)return'Não foram identificados fatores de proteção claramente descritos nos registros selecionados.';const principais=temas.slice(0,2).map(t=>t.categoria.toLowerCase()),demais=temas.slice(2).map(t=>t.categoria.toLowerCase()),partes=[`${juntarLista(principais)} ${principais.length>1?'aparecem':'aparece'} com maior frequência entre os recursos registrados.`];if(demais.length)partes.push(`${juntarLista(demais)} também ${demais.length>1?'foram mencionados':'foi mencionado'}.`);return partes.join(' ')}

function impactosCotidiano(lista){const temas=tabularTemas(lista,MAPA_IMPACTOS);if(!temas.length)return'Os registros não descrevem claramente impactos no cotidiano.';const principais=temas.slice(0,2).map(t=>t.categoria.toLowerCase()),demais=temas.slice(2).map(t=>t.categoria.toLowerCase());return `Os registros mencionam impactos principalmente em ${juntarLista(principais)}${demais.length?`, além de referências a ${juntarLista(demais)}`:''}.`}

const PERGUNTA_EXTRA_POR_PROFISSIONAL={
  'Psicólogo(a)':'Quais emoções, pensamentos ou situações mencionadas nos registros merecem ser explorados nas próximas sessões?',
  'Psiquiatra':'Há aspectos relacionados às medicações em uso ou a ajustes relatados pela pessoa que merecem ser avaliados pelo profissional em relação às mudanças percebidas no período?',
  'Médico(a)':'Há aspectos clínicos que podem ajudar a compreender os sintomas físicos, alterações de sono ou apetite relatados?',
  'Terapeuta ocupacional':'Quais rotinas, ambientes ou adaptações poderiam reduzir a sobrecarga percebida no cotidiano?',
  'Assistente social':'Existem redes de apoio, recursos comunitários ou encaminhamentos que poderiam ser úteis neste momento?'
};
function pontosConsulta(lista,observacoes,profissionalTipo){const perguntas=['Como a pessoa está se sentindo em relação ao período descrito neste relatório?'];const temasMudancas=tabularTemas(lista,MAPA_MUDANCAS);perguntas.push(temasMudancas.length?`Há aspectos relacionados a ${temasMudancas[0].categoria}, mencionado(a) nos registros, que a pessoa gostaria de discutir na consulta?`:'Quais mudanças percebidas no período merecem ser exploradas na consulta?');const temasGatilhos=tabularTemas(lista,MAPA_GATILHOS);perguntas.push(temasGatilhos.length?`Como lidar com os episódios relacionados a ${temasGatilhos[0].categoria.toLowerCase()}?`:'Há contextos ou situações que a pessoa gostaria de compreender melhor com o profissional?');perguntas.push(PERGUNTA_EXTRA_POR_PROFISSIONAL[profissionalTipo]||'Quais aspectos dos registros podem orientar os próximos passos do acompanhamento?','As estratégias já tentadas pela pessoa têm sido úteis? Há outras que poderiam ajudar?','Necessita de avaliação profissional adicional em relação aos temas trazidos neste relatório?');let texto=perguntas.map((p,i)=>`${i+1}. ${p}`).join('\n');if(observacoes)texto+=`\n\nObservações adicionais informadas pela pessoa:\n${observacoes}`;return texto}

const OBSERVACAO_EXTRA_POR_PROFISSIONAL={
  'Psiquiatra':'Os registros do período também mencionam sono, energia e medicações informadas pela pessoa.',
  'Médico(a)':'Os registros do período também mencionam sintomas físicos e alterações percebidas.',
  'Terapeuta ocupacional':'Os registros do período também mencionam impacto em rotina e autonomia.',
  'Assistente social':'Os registros do período também mencionam rede de apoio e recursos relatados.'
};
// Reaproveita as mesmas tabulações já usadas nas seções de mudanças, gatilhos
// e impactos (nenhuma lista de palavras-chave nova) — só reordena por
// frequência. Nunca recomenda técnica de intervenção nem indica prioridade
// clínica: a frase final deixa isso explicitamente a cargo da profissional.
function temasMaisRecorrentes(lista,profissionalTipo){const candidatos=[...tabularTemas(lista,MAPA_MUDANCAS),...tabularTemas(lista,MAPA_GATILHOS),...tabularTemas(lista,MAPA_IMPACTOS)].sort((a,b)=>b.contagem-a.contagem).slice(0,3);if(!candidatos.length)return'Os registros selecionados não indicam temas recorrentes claros.';const itens=candidatos.map(c=>`${c.categoria.toLowerCase()} (${c.contagem} de ${c.total} registros)`),linhas=[`Os temas mais recorrentes foram ${juntarLista(itens)}.`];const extra=OBSERVACAO_EXTRA_POR_PROFISSIONAL[profissionalTipo];if(extra)linhas.push(extra);linhas.push('A relevância clínica e eventual priorização destes temas devem ser avaliadas pelo profissional responsável.');return linhas.join('\n')}

// A seção de risco nunca é aceita de uma reescrita externa, sob nenhuma condição.
// Uma versão anterior tentava comparar o texto original com a reescrita por
// presença de palavras-chave (ex.: "plano", "intenção") para permitir a reescrita
// só quando os mesmos achados apareciam nos dois — mas a frase padrão de recusa
// ("não fornecem informações suficientes para determinar a presença de plano,
// intenção...") já contém essas mesmas palavras negando-as, então uma resposta
// fabricada que afirmasse "a pessoa tem um plano definido e intenção" passava
// pela checagem sem ser detectada. Comparação de texto livre não é confiável o
// bastante para essa seção; por isso a seção de risco é sempre o texto local,
// nunca a versão colada, sem exceção.
// Extrai, por código (nunca por IA), a frase original do registro que bateu
// a palavra-chave de uma categoria de risco — verbatim, sem paráfrase, sem
// risco de "pensei em" virar "tentou". Só é chamada quando a pessoa marcou
// "Incluir detalhes íntimos"; sem isso, a seção continua só com categoria e
// contagem, como antes.
function trechoDeRisco(lista,achadosCategoria,palavras){
  const id=[...achadosCategoria][0];if(!id)return null;
  const registro=lista.find(r=>r.id===id);if(!registro)return null;
  const texto=registroTextoBusca(registro),frases=texto.split(/(?<=[.!?\n])\s+/).map(f=>f.trim()).filter(Boolean);
  const frase=frases.find(f=>palavras.some(p=>normalizarTexto(f).includes(p)))||texto,palavraDisparo=palavras.find(p=>normalizarTexto(frase).includes(p));
  const palavrasFrase=frase.trim().split(/\s+/).filter(Boolean),maxPalavras=36,indiceDisparo=Math.max(0,palavrasFrase.findIndex((_,i)=>normalizarTexto(palavrasFrase.slice(i,i+Math.max(1,palavraDisparo?.split(/\s+/).length||1)).join(' ')).includes(palavraDisparo||''))),inicio=Math.max(0,Math.min(indiceDisparo-12,palavrasFrase.length-maxPalavras)),fim=Math.min(palavrasFrase.length,inicio+maxPalavras);
  const trecho=(inicio?'… ':'')+palavrasFrase.slice(inicio,fim).join(' ')+(fim<palavrasFrase.length?' …':'');
  return trecho?`Trecho registrado: "${trecho}" (${formatarData(registro.createdAt)}).`:null;
}
function detectarRisco(lista,incluirTrechos){const achados={};Object.keys(MAPA_RISCO).forEach(chave=>achados[chave]=new Set());lista.forEach(r=>{const texto=normalizarTexto(registroTextoBusca(r));Object.entries(MAPA_RISCO).forEach(([chave,palavras])=>{if(palavras.some(p=>texto.includes(p)))achados[chave].add(r.id)})});const rotulos={pensamentosDeMorte:'Pensamentos de morte',autolesao:'Autolesão',medicacaoAlemPrescrito:'Vontade de tomar medicação além do prescrito',atendimentoHospitalar:'Atendimento hospitalar por crise'};const linhas=[];let algumaMencao=false;const adicionar=(chave,rotulo)=>{if(!achados[chave].size)return false;linhas.push(rotulo);if(incluirTrechos){const trecho=trechoDeRisco(lista,achados[chave],MAPA_RISCO[chave]);if(trecho)linhas.push(trecho)}return true};['pensamentosDeMorte','autolesao','medicacaoAlemPrescrito','atendimentoHospitalar'].forEach(chave=>{if(adicionar(chave,`${rotulos[chave]}: mencionado(a) em ${achados[chave].size} registro(s).`))algumaMencao=true});const temPlano=achados.plano.size>0,temIntencao=achados.intencao.size>0,temMeios=achados.acessoAMeios.size>0;if(adicionar('plano',`Plano: mencionado em ${achados.plano.size} registro(s).`))algumaMencao=true;if(adicionar('intencao',`Intenção: mencionada em ${achados.intencao.size} registro(s).`))algumaMencao=true;if(adicionar('acessoAMeios',`Acesso a meios: mencionado em ${achados.acessoAMeios.size} registro(s).`))algumaMencao=true;if(!temPlano&&!temIntencao&&!temMeios)linhas.push('Os registros não fornecem informações suficientes para determinar a presença de plano, intenção ou acesso atual a meios. Recomenda-se avaliação direta pela profissional.');if(!algumaMencao)linhas.unshift('Nenhuma menção explícita a pensamentos de morte, autolesão ou atendimento hospitalar por crise foi identificada nos registros selecionados.');return linhas.join('\n')}

function numerarPerguntas(texto,inicio=13){let quantidade=0;const resultado=String(texto||'').replace(/^\d+\.\s+(.+)$/gm,(_,pergunta)=>`${inicio+quantidade++}. ${pergunta}`);return{texto:resultado,quantidade}}
function montarRelatorioResumido(dados){const secoesAtivas=new Set($$('.secao-relatorio-toggle:checked').map(x=>x.dataset.secao)),blocos=['RELATÓRIO RESUMIDO PARA ACOMPANHAMENTO','','1. IDENTIFICAÇÃO',dados.identificacao];if(secoesAtivas.has('clinico'))blocos.push('','2. INFORMAÇÕES CLÍNICAS DECLARADAS PELA PESSOA',dados.clinico);if(secoesAtivas.has('objetivo'))blocos.push('','3. OBJETIVO INFORMADO PELA PESSOA',dados.objetivo);if(secoesAtivas.has('estadoAtual'))blocos.push('','4. ESTADO ATUAL',`${dados.estadoAtual}\n${dados.emocoes||''}`.trim());if(secoesAtivas.has('mudancas'))blocos.push('','5. MUDANÇAS PERCEBIDAS NO PERÍODO',dados.mudancas);if(secoesAtivas.has('gatilhos'))blocos.push('','6. POSSÍVEIS GATILHOS E CONTEXTOS',dados.gatilhos);blocos.push('','7. SITUAÇÕES DE RISCO',dados.risco);if(secoesAtivas.has('estrategias'))blocos.push('','8. ESTRATÉGIAS UTILIZADAS',dados.estrategias);if(secoesAtivas.has('protecao'))blocos.push('','9. RECURSOS E FATORES DE PROTEÇÃO IDENTIFICADOS NOS REGISTROS',dados.protecao);if(secoesAtivas.has('impactos'))blocos.push('','10. IMPACTOS NO COTIDIANO',dados.impactos);if(secoesAtivas.has('recorrentes'))blocos.push('','11. TEMAS MAIS RECORRENTES NOS REGISTROS',dados.recorrentes);let numeroLimitacoes=13;if(secoesAtivas.has('consulta')){const perguntas=numerarPerguntas(dados.pontosConsulta);blocos.push('','12. QUESTÕES PARA DISCUSSÃO COM O PROFISSIONAL',perguntas.texto);numeroLimitacoes+=perguntas.quantidade}blocos.push('',`${numeroLimitacoes}. LIMITAÇÕES`,'Este documento organiza informações selecionadas pela própria pessoa. Não constitui diagnóstico, laudo, prontuário ou avaliação profissional.');return blocos.join('\n')}

function montarAnexoCompleto(lista){const linhas=['===== ANEXO: REGISTROS COMPLETOS (opcional) =====','Os registros completos podem conter informações íntimas, nomes de terceiros e linguagem pessoal. Áudios locais e transcrições legadas não são incorporados.',''];lista.forEach(r=>{linhas.push(`${formatarData(r.createdAt)} — ${r.title}`,`Sentimentos: ${textoSentimentos(r)}; intensidade: ${r.intensity??'não informada'}.`,`Registro: ${r.text||'Sem texto escrito.'}`);if(r.helped)linhas.push(`O que ajudou: ${r.helped}`);if(r.worsened)linhas.push(`O que piorou: ${r.worsened}`);linhas.push('')});return linhas.join('\n').trim()}

function primeiraFraseCurta(texto,maxPalavras=25){const primeira=String(texto||'').split(/(?<=[.!?])\s+/)[0]||'',palavras=primeira.trim().split(/\s+/).filter(Boolean);return palavras.slice(0,maxPalavras).join(' ')+(palavras.length>maxPalavras?'…':'')}
function removerNomesProvaveis(texto){return String(texto||'').replace(/\b(meu|minha)\s+(marido|esposa|companheiro|companheira|namorado|namorada|pai|mãe|irmão|irmã|filho|filha|amigo|amiga)\s+[A-ZÀ-Ú][a-zà-ú]+/g,'$1 $2')}
function montarCitacoes(lista,removerTerceiros){return lista.slice(0,6).map(r=>{let trecho=primeiraFraseCurta(r.text);if(removerTerceiros)trecho=removerNomesProvaveis(trecho);return trecho?`"${trecho}" (${formatarData(r.createdAt)})`:null}).filter(Boolean).join('\n')}

function contarPalavras(texto){return String(texto||'').trim().split(/\s+/).filter(Boolean).length}
function atualizarContadorPalavras(){const n=contarPalavras($('#texto-relatorio-editavel').value),el=$('#contador-palavras-relatorio');el.textContent=n?`${n} palavra(s) no relatório principal (recomendado: até ~700 para até 2 páginas).`:'';el.classList.toggle('erro',n>700)}

function gerarRelatorio(evento){
  evento.preventDefault();
  preencherNomeRelatorio();
  let profissionalTipo=$('#relatorio-profissional').value;if(profissionalTipo==='Outro profissional')profissionalTipo=$('#relatorio-outro-profissional').value.trim()||profissionalTipo;
  const profissionalNome=$('#relatorio-nome-profissional').value.trim(),lista=registrosSelecionadosRelatorio();
  if(!lista.length){$('#status-relatorio').textContent='Selecione ao menos um registro que corresponda ao período.';$('#resultado-relatorio').hidden=false;return}
  const dados={identificacao:identificacaoRelatorio(lista,profissionalTipo,profissionalNome),clinico:informacoesClinicasDeclaradas(),objetivo:$('#relatorio-objetivo').value.trim()||'Não informado.',estadoAtual:estadoAtual(lista),emocoes:resumoEmocoes(lista),mudancas:mudancasPercebidas(lista),gatilhos:gatilhosContextos(lista),risco:detectarRisco(lista,$('#relatorio-incluir-detalhes-intimos').checked),estrategias:estrategiasUtilizadas(lista),protecao:fatoresProtecao(lista),impactos:impactosCotidiano(lista),recorrentes:temasMaisRecorrentes(lista,profissionalTipo),pontosConsulta:pontosConsulta(lista,$('#observacoes-relatorio').value.trim(),profissionalTipo)};
  let texto=montarRelatorioResumido(dados);
  if($('#relatorio-incluir-citacoes').checked){const citacoes=montarCitacoes(lista,!$('#relatorio-incluir-nomes-terceiros').checked);if(citacoes)texto+=`\n\n===== CITAÇÕES BREVES DOS REGISTROS (opcional) =====\n${citacoes}`}
  estado.relatorioAtual={id:idSeguro(),profissional:profissionalTipo,inicio:$('#relatorio-inicio').value,fim:$('#relatorio-fim').value,registros:lista.map(r=>r.id),texto,createdAt:new Date().toISOString()};
  estado.dadosRelatorioAtual=dados;
  $('#titulo-previa-relatorio').textContent=`Relatório resumido para ${profissionalTipo}`;
  $('#texto-relatorio-editavel').value=texto;
  atualizarContadorPalavras();
  $('#resultado-relatorio').hidden=false;
  $('#status-relatorio').textContent='Revise livremente: você pode editar o texto antes de salvar, ou usar as opções acima para incluir mais ou menos informações.';
  $('#resultado-relatorio').scrollIntoView({behavior:movimento()});
}
function escaparHTML(valor){return String(valor).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
function relatorioParaHTML(texto){let primeiroConteudo=true;return String(texto||'').split(/\r?\n/).map(linha=>{const limpa=linha.trim();if(!limpa)return'<div class="espaco" aria-hidden="true"></div>';if(primeiroConteudo){primeiroConteudo=false;return`<h1>${escaparHTML(limpa)}</h1>`}const anexo=limpa.match(/^=+\s*(.*?)\s*=+$/),temLetras=/[A-Za-zÀ-ÿ]/.test(limpa),tituloNumerado=/^\d+\.\s+/.test(limpa)&&limpa===limpa.toLocaleUpperCase('pt-BR');if(anexo)return`<h2>${escaparHTML(anexo[1])}</h2>`;if(temLetras&&tituloNumerado)return`<h2>${escaparHTML(limpa)}</h2>`;return`<p>${escaparHTML(linha)}</p>`}).join('')}
function documentoImpressaoRelatorio(texto,profissional='profissional'){const tituloArquivo=escaparHTML(String(profissional).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-'));return`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>relatorio-para-${tituloArquivo}</title><style>@page{size:A4;margin:16mm 15mm 18mm}*{box-sizing:border-box}html{color:#302b45;background:#fff}body{max-width:180mm;margin:24px auto;padding:0 15px;font:15px/1.55 Arial,sans-serif}h1{margin:0 0 22px;font-size:24px;line-height:1.2;letter-spacing:.015em}h2{margin:20px 0 8px;padding-bottom:4px;border-bottom:1px solid #d8d3e6;font-size:16px;line-height:1.3;break-after:avoid-page;page-break-after:avoid}p{margin:0 0 6px;white-space:pre-wrap;overflow-wrap:anywhere;orphans:3;widows:3}.espaco{height:8px}@media print{body{max-width:none;margin:0;padding:0}h1,h2{break-after:avoid-page;page-break-after:avoid}a{color:inherit;text-decoration:none}}</style><body><main>${relatorioParaHTML(texto)}</main><script>onload=()=>print()<\/script></body></html>`}
function imprimirRelatorio(){const texto=$('#texto-relatorio-editavel').value.trim();if(!texto)return;const profissional=estado.relatorioAtual?.profissional||'profissional',janela=open('','_blank');if(!janela)return $('#status-relatorio').textContent='Permita a janela de impressão no navegador.';janela.opener=null;janela.document.write(documentoImpressaoRelatorio(texto,profissional));janela.document.close()}
async function salvarRelatorioAtual(){if(!estado.relatorioAtual)return;const item={...estado.relatorioAtual,texto:$('#texto-relatorio-editavel').value,updatedAt:new Date().toISOString()};try{await armazenamento.salvarRelatorio(item);estado.relatorioAtual=item;$('#status-relatorio').textContent='Relatório salvo neste aparelho.'}catch{$('#status-relatorio').textContent='Não foi possível salvar o relatório agora.'}}
function cancelarRelatorio(){estado.relatorioAtual=null;estado.dadosRelatorioAtual=null;$('#texto-relatorio-editavel').value='';$('#contador-palavras-relatorio').textContent='';$('#resultado-relatorio').hidden=true}
function anexarRegistrosCompletos(){if(!estado.relatorioAtual)return $('#status-relatorio').textContent='Gere o relatório antes de anexar os registros completos.';if(!confirm('Os registros completos podem conter informações íntimas, nomes de terceiros e linguagem pessoal. Confirme se deseja incluí-los.'))return;const lista=estado.registros.filter(r=>estado.relatorioAtual.registros.includes(r.id)),anexo=montarAnexoCompleto(lista);$('#texto-relatorio-editavel').value=$('#texto-relatorio-editavel').value.trimEnd()+'\n\n'+anexo;atualizarContadorPalavras();$('#status-relatorio').textContent='Registros completos anexados. Revise antes de salvar ou imprimir.'}

// --- Prompt pronto para colar em qualquer IA (gratuito, sem backend) -------
// "identificacao" (nome da pessoa) e "clinico" (diagnóstico/medicação declarados)
// nunca vão para o prompt de IA por padrão — são dados sensíveis demais para
// sair do aparelho sem que a pessoa perceba. Se um dia isso mudar, deve exigir
// uma opção separada e explícita, nunca fazer parte do envio padrão.
function payloadSecoesIA(dados){const{identificacao,clinico,emocoes,...resto}=dados;return{...resto,contextoEmocional:emocoes}}
const INSTRUCOES_PROMPT_IA=`Você vai reescrever seções de um relatório de acompanhamento emocional em prosa profissional e neutra, em português do Brasil, para uma pessoa apresentar a um(a) profissional de psicologia, psiquiatria, medicina, terapia ocupacional ou assistência social.

Regras obrigatórias, sem nenhuma exceção:
- Nunca diagnostique e nunca afirme relação de causa e efeito que não esteja explícita nos dados abaixo. Nunca complete lacunas por inferência.
- Comece frases preferencialmente com: "A pessoa relata", "Foi registrado", "A pessoa percebe", "Segundo o relato", "Nos registros selecionados" — ou variações neutras equivalentes. Não escreva uma percepção subjetiva da pessoa como se fosse fato objetivo (ex.: se a pessoa escreveu "ninguém se importa comigo", não escreva "ninguém oferece apoio à pessoa" — escreva "a pessoa relata sentir que não recebe apoio").
- Use SOMENTE os dados abaixo, já resumidos localmente. Nunca invente fatos, nomes, datas ou números que não estejam aqui.
- Preserve a história, não só as categorias: quando os dados trouxerem um acontecimento, contexto ou experiência concreta (não só "categoria: mencionado(a) em N de M registros"), mantenha essa informação de forma resumida e fiel, em vez de reduzir tudo à categoria isolada. Prefira "Foram registrados conflitos conjugais relacionados a mudanças de planos, promessas não cumpridas e sensação de não poder contar com o parceiro" a apenas "Conflitos conjugais foram mencionados".
- Quando uma expressão curta da própria pessoa ajudar a compreender sua experiência, você pode preservá-la entre aspas, deixando claro que é um relato dela (ex.: "descreve, em suas próprias palavras, sentir-se 'como um objeto para os outros'"). Não corrija o sentido, não aumente nem suavize a gravidade da expressão — pode corrigir só erros gramaticais quando necessário para compreensão.
- Se os dados mostrarem momentos diferentes dentro do período (ex.: sofrimento intenso em um momento e retomada de atividades em outro), preserve essa oscilação em vez de resumir o período inteiro como uma tendência única — só quando ambos os elementos estiverem presentes nos dados.
- Escreva em prosa fluida e natural, não em lista mecânica. Os dados de entrada vêm no formato "categoria: mencionado(a) em N de M registros" — não reproduza essa fórmula item por item nem encadeie várias contagens seguidas na mesma frase (ex.: evite "X foi mencionado em N de M registros, Y foi mencionado em N de M registros, Z foi mencionado em..."). Em vez disso: destaque em frases próprias os 2 ou 3 temas de maior contagem de cada seção, e resuma os demais coletivamente em uma frase à parte (ex.: "com menor frequência, também apareceram menções a X e Y"). Você pode omitir contagens exatas nessa síntese, desde que não invente números novos nem esconda nenhum tema presente nos dados.
- Varie a construção das frases entre as seções; não repita a mesma estrutura sintática em sequência.
- O campo "risco" é só contexto: já contém a decisão final sobre situações de risco, calculada de forma determinística, sem IA, e será mantido exatamente como está não importa o que você escreva nele. Não tente reescrevê-lo; pode devolvê-lo sem mudanças ou omiti-lo da resposta.
- O campo "contextoEmocional" também é apenas contexto determinístico. Ele contém emoções escolhidas pela própria pessoa e contagens locais. Não altere números, não trate frequência como diagnóstico e não tente reescrever esse campo.
- Não use jargão clínico nem termos diagnósticos (ex.: não escreva "depressão", "transtorno" ou "quadro clínico").
- Mantenha cada seção curta, no mesmo espírito do texto original.
- Responda SOMENTE com um objeto JSON válido, com exatamente as mesmas chaves recebidas abaixo, sem markdown, sem comentários, sem texto fora do JSON.

Dados:`;
function montarPromptIA(payload){return`${INSTRUCOES_PROMPT_IA}\n${JSON.stringify(payload,null,2)}`}
function abrirPromptIA(){if(!estado.dadosRelatorioAtual)return $('#status-relatorio').textContent='Gere o relatório antes de criar o prompt para IA.';console.info('[Relatório IA] chamada manual iniciada');const payload=payloadSecoesIA(estado.dadosRelatorioAtual);$('#texto-prompt-ia').value=montarPromptIA(payload);$('#resposta-ia-colada').value='';$('#status-prompt-ia').textContent='';abrirModal($('#tela-prompt-ia'))}
async function copiarPromptIA(){const texto=$('#texto-prompt-ia').value;try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(texto);else{const el=$('#texto-prompt-ia');el.select();document.execCommand('copy')}$('#status-prompt-ia').textContent='Prompt copiado. Cole em uma IA de sua confiança.'}catch{$('#status-prompt-ia').textContent='Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.'}}
function aplicarRespostaIA(){
  const bruto=$('#resposta-ia-colada').value.trim();
  if(!bruto)return $('#status-prompt-ia').textContent='Cole a resposta da IA antes de aplicar.';
  if(!estado.dadosRelatorioAtual)return;
  console.info('[Relatório IA] resposta recebida');
  let json;const semCerca=bruto.replace(/^```(?:json)?\s*/i,'').replace(/```\s*$/,'').trim(),inicio=semCerca.indexOf('{'),fim=semCerca.lastIndexOf('}'),candidato=inicio>=0&&fim>inicio?semCerca.slice(inicio,fim+1):semCerca;
  try{json=JSON.parse(candidato)}
  catch{console.warn('[Relatório IA] resposta inválida');console.info('[Relatório IA] fallback local utilizado');return $('#status-prompt-ia').textContent='Não consegui interpretar a resposta como JSON. Copie a resposta completa, incluindo as chaves { }.'}
  if(!json||typeof json!=='object'||Array.isArray(json)){console.warn('[Relatório IA] resposta inválida');console.info('[Relatório IA] fallback local utilizado');return $('#status-prompt-ia').textContent='A resposta colada não é um objeto JSON válido.'}
  console.info('[Relatório IA] JSON interpretado');
  const payloadOriginal=payloadSecoesIA(estado.dadosRelatorioAtual),secoesRevisadas={};
  const aplicadas=[];for(const chave of Object.keys(payloadOriginal)){if(!['risco','contextoEmocional'].includes(chave)&&typeof json[chave]==='string'&&json[chave].trim()){secoesRevisadas[chave]=json[chave].trim();aplicadas.push(chave)}else secoesRevisadas[chave]=payloadOriginal[chave]}
  if(!aplicadas.length){console.warn('[Relatório IA] resposta inválida: nenhum campo reescrito utilizável');console.info('[Relatório IA] fallback local utilizado');return $('#status-prompt-ia').textContent='O JSON é válido, mas não contém nenhum campo de texto reconhecido para aplicar.'}
  secoesRevisadas.risco=payloadOriginal.risco; // nunca aceito de fora, sob nenhuma condição — ver comentário no início desta seção
  const dadosFinal={...estado.dadosRelatorioAtual,...secoesRevisadas};
  let texto=montarRelatorioResumido(dadosFinal);
  if($('#relatorio-incluir-citacoes').checked){const lista=estado.registros.filter(r=>estado.relatorioAtual?.registros?.includes(r.id));const citacoes=montarCitacoes(lista,!$('#relatorio-incluir-nomes-terceiros').checked);if(citacoes)texto+=`\n\n===== CITAÇÕES BREVES DOS REGISTROS (opcional) =====\n${citacoes}`}
  $('#texto-relatorio-editavel').value=texto;
  estado.dadosRelatorioAtual=dadosFinal;if(estado.relatorioAtual){estado.relatorioAtual={...estado.relatorioAtual,texto}}
  console.info(`[Relatório IA] campos reescritos aplicados: ${aplicadas.length}`);
  atualizarContadorPalavras();
  fecharModal($('#tela-prompt-ia'));
  $('#status-relatorio').textContent='Texto aprimorado por IA aplicado. Revise com atenção antes de salvar ou imprimir.';
}

function movimento() { return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; }
function abrirModal(modal) { estado.ultimoFoco = document.activeElement; modal.hidden = false; document.body.classList.add('sem-rolagem'); $('button,a,input,[tabindex]:not([tabindex="-1"])', modal)?.focus(); }
function fecharModal(modal) { modal.hidden = true; document.body.classList.remove('sem-rolagem'); estado.ultimoFoco?.focus?.(); }
function prenderFoco(evento, modal) { if (evento.key !== 'Tab') return; const itens = $$('button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])', modal).filter(x=>x.offsetParent!==null); if (!itens.length) return; const [primeiro] = itens, ultimo = itens.at(-1); if (evento.shiftKey && document.activeElement === primeiro) { evento.preventDefault(); ultimo.focus(); } else if (!evento.shiftKey && document.activeElement === ultimo) { evento.preventDefault(); primeiro.focus(); } }
function iniciarRespiracao() { const r=estado.respiracao; clearInterval(r.timer); Object.assign(r,{ativa:true,pausada:false,ciclo:1,fase:'inspirar',restante:4}); $('#acoes-respiracao').hidden=false; $('#acoes-finais').hidden=true; $('#registrar-apos-respirar').hidden=bloqueioAtivo;$('#continuar-apoio').hidden=bloqueioAtivo; abrirModal($('#tela-respiracao')); atualizarRespiracao(); r.timer=setInterval(passoRespiracao,1000); }
function atualizarRespiracao() { const r=estado.respiracao; $('#instrucao-respiracao').textContent = r.fase === 'inspirar' ? 'Inspire devagar' : 'Solte o ar devagar'; $('#numero-respiracao').textContent=r.restante; $('#ciclo-respiracao').textContent=`Ciclo ${r.ciclo} de 5`; $('#pausar-respiracao').textContent=r.pausada?'Continuar':'Pausar'; }
function passoRespiracao() { const r=estado.respiracao; if (!r.ativa || r.pausada) return; r.restante--; if (r.restante <= 0) { if (r.fase==='inspirar') { r.fase='soltar'; r.restante=6; } else if (r.ciclo<5) { r.ciclo++; r.fase='inspirar'; r.restante=4; } else return finalizarRespiracao(); } atualizarRespiracao(); }
function finalizarRespiracao() { const r=estado.respiracao; clearInterval(r.timer); r.ativa=false; $('#instrucao-respiracao').textContent='Você concluiu. Perceba como está se sentindo agora.'; $('#numero-respiracao').textContent='✓'; $('#ciclo-respiracao').textContent='Cinco ciclos concluídos'; $('#acoes-respiracao').hidden=true; $('#acoes-finais').hidden=false; $('#respirar-novamente').focus(); }
function pararRespiracao() { const r=estado.respiracao; clearInterval(r.timer); r.ativa=false; fecharModal($('#tela-respiracao')); if(bloqueioAtivo)abrirSOS(); }
function registrarEstrategia() { pararRespiracao(); location.hash='diario'; $('#texto-registro').focus(); $('#texto-registro').value ||= 'Depois de respirar, estou me sentindo '; $('#ajudou-registro').value ||= 'Respiração guiada'; }

function mostrarApoio(tipo) {
  const box=$('#apoio-progressivo'); box.hidden=false;
  const textos={regular:escolherFrase(),confianca:'Você pode escolher alguém que escute sem julgar. Se quiser, configure um contato na tela de ajuda urgente; o aplicativo só facilitará a ligação quando você tocar.',perguntas:'O que ajudaria mais agora? Você pode escrever, apenas escolher uma opção ou ficar em silêncio por alguns instantes.'}; box.textContent=textos[tipo]||textos.perguntas;
}
function contato() { try { return JSON.parse(localStorage.getItem(CHAVE_CONTATO)||'null'); } catch { return null; } }
function atualizarContato() { const c=contato(); $('#nome-contato').textContent=c?.name?`Conversar com ${c.name}${c.phone?` · final ${c.phone.slice(-4)}`:''}`:'Configure um contato abaixo'; $('#contato-nome').value=c?.name||''; $('#contato-telefone').type='password'; $('#contato-telefone').value=c?.phone||''; $('#contato-mensagem').value=c?.message||'Não estou bem agora. Não precisa resolver nada, apenas fique comigo e, se puder, entre em contato.'; }
function abrirSOS(){if(!bloqueioAtivo)return;const c=contato(),permitidas=new Set(configuracaoPin()?.sos||['samu','cvv','contato','whatsapp','respirar']);[['sos-samu','samu'],['sos-cvv','cvv'],['sos-contato','contato'],['sos-whatsapp','whatsapp'],['sos-respirar','respirar']].forEach(([id,tipo])=>{$('#'+id).hidden=!permitidas.has(tipo)||(tipo==='contato'&&!c?.phone)||(tipo==='whatsapp'&&!c?.phone)});$('#sos-contato').href='#';$('#sos-contato-mascarado').textContent=c?.phone?`Contato •••• ${c.phone.slice(-4)}`:'Contato não configurado';$('#status-sos').textContent='';$('#tela-bloqueio').hidden=true;$('#tela-sos').hidden=false;$('#voltar-pin').focus()}
function voltarAoPin(){if(!bloqueioAtivo)return;$('#tela-sos').hidden=true;$('#tela-bloqueio').hidden=false;$('#pin-desbloqueio').value='';verificarBloqueioPin();if(!$('#pin-desbloqueio').disabled)$('#pin-desbloqueio').focus()}
function ligarContatoSOS(evento){evento.preventDefault();const c=contato();if(c?.phone)location.href=`tel:${c.phone}`}
function whatsappSOS(){const c=contato();if(!c?.phone)return $('#status-sos').textContent='Configure previamente um contato de confiança para usar esta opção.';const janela=window.open(`https://wa.me/${c.phone}?text=${encodeURIComponent('Preciso de ajuda agora. Por favor, entre em contato comigo.')}`,'_blank','noopener,noreferrer');$('#status-sos').textContent=janela?'WhatsApp aberto. A mensagem ainda não foi enviada; confirme no próprio WhatsApp.':'O navegador bloqueou a abertura. Permita pop-ups e tente novamente.'}
function abrirMensagemRapida() {
  const c=contato(), campo=$('#mensagem-rapida-texto');
  $$('.mensagem-pronta').forEach(botao=>botao.classList.remove('selecionada'));
  campo.value=''; $('#status-mensagem-rapida').textContent='';
  $('#destino-mensagem-rapida').textContent=c?.name?`A conversa será aberta com ${c.name}.`:'Configure um contato de confiança para abrir a conversa correta.';
  abrirModal($('#tela-mensagem-rapida'));
}
function escolherMensagem(botao) {
  $$('.mensagem-pronta').forEach(item=>item.classList.toggle('selecionada',item===botao));
  $('#mensagem-rapida-texto').value=botao.textContent.trim(); $('#mensagem-rapida-texto').focus();
}
function abrirWhatsAppMensagemRapida() {
  const c=contato(), mensagem=$('#mensagem-rapida-texto').value.trim();
  if(!mensagem){$('#status-mensagem-rapida').textContent='Escolha ou escreva uma mensagem primeiro.';return $('#mensagem-rapida-texto').focus()}
  if(!c?.phone){$('#status-mensagem-rapida').textContent='Configure um contato de confiança antes de abrir o WhatsApp.';return $('#configurar-contato-mensagem').focus()}
  window.open(`https://wa.me/${c.phone}?text=${encodeURIComponent(mensagem)}`,'_blank','noopener,noreferrer');
  $('#status-mensagem-rapida').textContent='WhatsApp aberto com a mensagem preenchida. Confirme o envio no próprio WhatsApp.';
}
async function copiarMensagemRapida() {
  const campo=$('#mensagem-rapida-texto'), mensagem=campo.value.trim();
  if(!mensagem){$('#status-mensagem-rapida').textContent='Escolha ou escreva uma mensagem primeiro.';return campo.focus()}
  try { if(navigator.clipboard?.writeText) await navigator.clipboard.writeText(mensagem); else {campo.select();document.execCommand('copy');campo.setSelectionRange(0,0)} $('#status-mensagem-rapida').textContent='Mensagem copiada. Você decide onde e quando enviar.'; }
  catch { $('#status-mensagem-rapida').textContent='Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.'; }
}

document.addEventListener('click', e => {
  const acao=e.target.closest('[data-acao]')?.dataset.acao; if (acao==='respirar') iniciarRespiracao(); if (acao==='escrever') { location.hash='diario'; $('#texto-registro').focus(); } if (acao==='regular'||acao==='confianca') mostrarApoio(acao); if (acao==='nao-consigo-falar') abrirMensagemRapida(); if (acao==='urgente') { atualizarContato(); abrirModal($('#tela-urgente')); }
  const card=e.target.closest('.card-registro');if(card&&e.target.closest('.alternar-registro')){const botao=e.target.closest('.alternar-registro'),completo=$('.registro-completo',card),abrir=botao.getAttribute('aria-expanded')!=='true';botao.setAttribute('aria-expanded',String(abrir));botao.textContent=abrir?'Recolher registro':'Ver registro completo';completo.hidden=!abrir;if(abrir){const registro=estado.registros.find(r=>r.id===card.dataset.id);if(registro)carregarAudioRegistro(registro,card)}else $('audio',completo)?.pause()} if (card && e.target.matches('.editar-registro')) editar(card.dataset.id); if (card && e.target.matches('.excluir-registro')) excluir(card.dataset.id); if (card && e.target.matches('.imprimir-registro')) imprimirRegistros(estado.registros.filter(r=>r.id===card.dataset.id),'Registro — Porto Seguro');
});
$('#abrir-apoio').addEventListener('click',()=>{location.hash='apoio';mostrarApoio('perguntas')}); $('#form-diario').addEventListener('submit',salvarRegistro); $('#cancelar-edicao').addEventListener('click',cancelarEdicao); $('#intensidade-registro').addEventListener('input',e=>$('#valor-intensidade').textContent=e.target.value); $('#intensidade-incerta').addEventListener('change',e=>{ $('#intensidade-registro').disabled=e.target.checked; $('#valor-intensidade').textContent=e.target.checked?'—':$('#intensidade-registro').value }); $('#sugerir-sentimento').addEventListener('click',()=>{estado.deslocamentoSugestoes=0;sugerir()});$('#adicionar-emocao').addEventListener('click',()=>{if(adicionarEmocaoPersonalizada($('#emocao-personalizada').value))$('#emocao-personalizada').value=''});$('#emocao-personalizada').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('#adicionar-emocao').click()}});$('#explicar-emocao').addEventListener('change',e=>$('#texto-explicacao-emocao').textContent=e.target.value?emocoes.descricoes[e.target.value]||'Esta emoção foi escrita pela pessoa e não possui uma explicação cadastrada.':'');
['pesquisa','filtro-sentimento','filtro-data'].forEach(id=>$('#'+id).addEventListener('input',renderizar)); $('#limpar-filtros').addEventListener('click',()=>{$('#pesquisa').value='';$('#filtro-sentimento').value='';$('#filtro-data').value='';renderizar()}); $('#baixar-backup').addEventListener('click',baixarBackup); $('#restaurar-backup').addEventListener('click',()=>$('#arquivo-backup').click()); $('#arquivo-backup').addEventListener('change',lerBackup); $('#mesclar-backup').addEventListener('click',()=>aplicarBackup(false)); $('#substituir-backup').addEventListener('click',()=>aplicarBackup(true)); $('#cancelar-backup').addEventListener('click',()=>{estado.backup=null;fecharModal($('#tela-restauracao'))}); $('#imprimir-diario').addEventListener('click',()=>imprimirRegistros(registrosVisiveis(),'Meu diário — Porto Seguro'));
$('#form-relatorio').addEventListener('submit',gerarRelatorio); $('#imprimir-relatorio').addEventListener('click',imprimirRelatorio); $('#salvar-relatorio').addEventListener('click',salvarRelatorioAtual); $('#cancelar-relatorio').addEventListener('click',cancelarRelatorio); $('#anexar-registros-completos').addEventListener('click',anexarRegistrosCompletos); $('#texto-relatorio-editavel').addEventListener('input',atualizarContadorPalavras); $('#gerar-prompt-ia').addEventListener('click',abrirPromptIA); $('#copiar-prompt-ia').addEventListener('click',copiarPromptIA); $('#aplicar-resposta-ia').addEventListener('click',aplicarRespostaIA); $('#fechar-prompt-ia').addEventListener('click',()=>fecharModal($('#tela-prompt-ia'))); $('#pausar-respiracao').addEventListener('click',()=>{const r=estado.respiracao;r.pausada=!r.pausada;atualizarRespiracao()}); $('#parar-respiracao').addEventListener('click',pararRespiracao); $('#fechar-respiracao').addEventListener('click',pararRespiracao); $('#respirar-novamente').addEventListener('click',iniciarRespiracao); $('#registrar-apos-respirar').addEventListener('click',registrarEstrategia); $('#continuar-apoio').addEventListener('click',()=>{pararRespiracao();location.hash='apoio';mostrarApoio('perguntas')}); $$('.fechar-modal').forEach(botao=>botao.addEventListener('click',()=>fecharModal(botao.closest('.modal'))));
$('#lista-mensagens-prontas').addEventListener('click',e=>{const botao=e.target.closest('.mensagem-pronta');if(botao)escolherMensagem(botao)}); $('#abrir-whatsapp-mensagem').addEventListener('click',abrirWhatsAppMensagemRapida); $('#copiar-mensagem').addEventListener('click',copiarMensagemRapida); $('#configurar-contato-mensagem').addEventListener('click',()=>{fecharModal($('#tela-mensagem-rapida'));atualizarContato();abrirModal($('#tela-urgente'));$('#contato-nome').focus()});
$('#form-contato').addEventListener('submit',e=>{e.preventDefault();const name=$('#contato-nome').value.trim(),phone=$('#contato-telefone').value.replace(/\D/g,''),message=$('#contato-mensagem').value.trim();if(!name||phone.length<10||phone.length>15||!message)return statusUrgente('Informe nome, WhatsApp com DDI e uma mensagem.',true);try{localStorage.setItem(CHAVE_CONTATO,JSON.stringify({name,phone,message}));atualizarContato();statusUrgente('Contato e mensagem salvos somente neste navegador.')}catch{statusUrgente('Não foi possível salvar o contato.',true)}}); $('#whatsapp-confianca').addEventListener('click',()=>{const c=contato();if(!c?.phone||!c?.message){$('#contato-nome').focus();return statusUrgente('Configure e salve o contato antes de abrir o WhatsApp.',true)}const janela=window.open(`https://wa.me/${c.phone}?text=${encodeURIComponent(c.message)}`,'_blank','noopener,noreferrer');statusUrgente(janela?'WhatsApp aberto com a mensagem preenchida. Confirme o envio no próprio WhatsApp.':'O navegador bloqueou a abertura. Permita pop-ups e tente novamente.',!janela)});
$('#aumentar-fonte').addEventListener('click',e=>{const ativo=document.documentElement.classList.toggle('fonte-grande');e.currentTarget.setAttribute('aria-pressed',ativo);e.currentTarget.textContent=ativo?'Texto padrão':'Aumentar texto'});
function atualizarBotaoTema(){const escuro=document.documentElement.dataset.theme==='dark',botao=$('#theme-toggle');botao.setAttribute('aria-label',escuro?'Ativar modo claro':'Ativar modo escuro');botao.querySelector('span').textContent=escuro?'☀️':'🌙';document.querySelector('meta[name="theme-color"]').content=escuro?'#201b2c':'#fff8fb'}
$('#theme-toggle').addEventListener('click',()=>{const tema=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=tema;try{localStorage.setItem('portoSeguro.tema.v1',tema)}catch{}atualizarBotaoTema()});atualizarBotaoTema();
document.addEventListener('keydown',e=>{const modal=$$('.modal').find(m=>!m.hidden);if(!modal){if(e.key==='Escape'&&$('#menu-principal').classList.contains('aberto'))fecharMenu(true);return}if(e.key==='Escape'){modal===$('#tela-respiracao')?pararRespiracao():modal===$('#tela-sos')?voltarAoPin():fecharModal(modal)}else prenderFoco(e,modal)});
$('#form-plano-seguranca').addEventListener('submit',salvarPlano); $('#imprimir-plano').addEventListener('click',imprimirPlano); $('#apagar-plano').addEventListener('click',apagarPlano);
$('#form-pos-crise').addEventListener('submit',salvarPosCrise); $('#limpar-pos-crise').addEventListener('click',()=>{limparPosCrise();$('#status-pos-crise').textContent='Campos limpos; nada foi salvo.';});
['antes','depois'].forEach(sufixo=>{const faixa=$(`#pos-intensidade-${sufixo}`), incerta=$(`#pos-incerta-${sufixo}`), valor=$(`#pos-valor-${sufixo}`); faixa.addEventListener('input',()=>{valor.textContent=faixa.value}); incerta.addEventListener('change',()=>{faixa.disabled=incerta.checked;valor.textContent=incerta.checked?'—':faixa.value});});
$('#form-caixa').addEventListener('submit',salvarCaixa);$('#apagar-caixa').addEventListener('click',apagarCaixa);$('#gravar-audio').addEventListener('click',gravarAudio);$('#parar-audio').addEventListener('click',pararGravacaoAudio);$('#descartar-audio').addEventListener('click',descartarAudio);$('#alternar-remocao-audio').addEventListener('click',alternarRemocaoAudio);configurarPlayerExclusivo($('#preview-audio-diario'),'Prévia do áudio deste registro');$('#preview-audio-diario').addEventListener('error',()=>{const erro=$('#erro-preview-audio');erro.textContent='Não foi possível reproduzir esta gravação neste navegador.';erro.hidden=false});
$('#form-perfil').addEventListener('submit',salvarPerfil);$('#form-perfil').addEventListener('input',agendarPerfil);$('#form-perfil').addEventListener('change',agendarPerfil);$('#redefinir-perfil').addEventListener('click',redefinirPerfil);$('#nova-frase').addEventListener('click',mostrarFrase);$$('.avaliar-frase').forEach(b=>b.addEventListener('click',()=>avaliarFrase(b.dataset.avaliacao)));
$('#form-pin').addEventListener('submit',configurarPin);$('#form-desbloqueio').addEventListener('submit',desbloquear);$('#bloquear-agora').addEventListener('click',bloquearAgora);$('#remover-pin').addEventListener('click',removerPin);$('#apagar-copia-antiga').addEventListener('click',apagarCopiaAntiga);['pointerdown','keydown','touchstart'].forEach(nome=>document.addEventListener(nome,reiniciarInatividade,{passive:true}));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)return;if(estado.playerAtivo)estado.playerAtivo.pause();if(configuracaoPin())bloquearAgora();else interromperAudioAtivo()});
addEventListener('storage',reagirMudancaPinOutraAba);
addEventListener('pagehide',()=>{const ativo=estado.controladorAudio?.estaAtivo();estado.controladorAudio?.liberar();if(ativo){atualizarControlesAudio('idle');$('#status-audio').textContent='A gravação foi encerrada ao fechar a página. Nenhum áudio novo foi salvo.'}});
addEventListener('pageshow',evento=>{if(evento.persisted&&configuracaoPin())bloquearAgora()});
$('#alternar-menu').addEventListener('click',()=>{const aberto=$('#menu-principal').classList.toggle('aberto');$('#alternar-menu').setAttribute('aria-expanded',String(aberto))});$('#menu-principal').addEventListener('click',e=>{if(e.target.closest('a'))fecharMenu()});document.addEventListener('pointerdown',e=>{if($('#menu-principal').classList.contains('aberto')&&!e.target.closest('#menu-principal')&&!e.target.closest('#alternar-menu'))fecharMenu()});$('#form-diario').addEventListener('change',e=>{if(!e.target.matches('input[name="sentimento"]'))return;if(e.isTrusted)delete e.target.dataset.selecionadaPorSugestao;const incerto=$$('input[name="sentimento"]').find(x=>x.value==='Não sei identificar');if(e.target===incerto&&incerto.checked)$$('input[name="sentimento"]').forEach(x=>{if(x!==incerto)x.checked=false});else if(e.target.checked&&incerto)incerto.checked=false;atualizarIntensidadesEmocoes()});addEventListener('hashchange',ativarSecao);prepararLimpezaAvancada();prepararSOS();prepararStatusUrgente();prepararSelecaoRelatorio();$('#config-sos').addEventListener('change',salvarPreferenciasSOS);$('#lista-registros').addEventListener('change',e=>{if(e.target.matches('.selecionar-registro'))alternarSelecaoRelatorio(e.target.value,e.target.checked)});$('#abrir-sos').addEventListener('click',abrirSOS);$('#voltar-pin').addEventListener('click',voltarAoPin);$('#sos-contato').addEventListener('click',ligarContatoSOS);$('#sos-whatsapp').addEventListener('click',whatsappSOS);$('#sos-respirar').addEventListener('click',()=>{$('#tela-sos').hidden=true;iniciarRespiracao()});if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)$('#status-audio').textContent='A gravação de áudio não está disponível neste navegador. O diário em texto continua funcionando normalmente.';ativarSecao();

// --- Sincronização opcional entre aparelhos (Firebase) ---------------------
const CHAVE_MODO_CONTA = 'portoSeguro.modoConta.v1';
function modoConta() { try { return localStorage.getItem(CHAVE_MODO_CONTA); } catch { return null; } }
function definirModoConta(modo) { try { localStorage.setItem(CHAVE_MODO_CONTA, modo); } catch {} }
function sincronizacao() { const s = window.PortoSeguroSync; if (s) s.inicializar(armazenamento); return s; }

function mostrarSeletorModoConta() { if (modoConta() || bloqueioAtivo) return; abrirModal($('#tela-modo-conta')); }

let sincronizacaoNovamenteSolicitada = false;
function motivoPausaSincronizacao(){if(bloqueioAtivo)return'bloqueado';if(!estado.armazenamentoPronto)return'armazenamento-nao-pronto';if(estado.modoArmazenamento!=='indexeddb')return'modo-compatibilidade';return null}
function informarPausaSincronizacao(resultado){const motivo=resultado?.motivo;if(motivo==='modo-compatibilidade')$('#status-sync-ultima').textContent='A sincronização fica pausada enquanto o IndexedDB não está disponível. Seus dados remotos não foram alterados.';else if(motivo==='armazenamento-nao-pronto')$('#status-sync-ultima').textContent='Aguarde o armazenamento local ficar pronto antes de sincronizar.';else if(motivo==='conta-local-diferente')$('#status-sync-ultima').textContent='Estes dados locais já estão vinculados a outra conta neste navegador. A sincronização foi bloqueada para não misturar informações entre contas.';else if(motivo==='vinculo-local-indisponivel')$('#status-sync-ultima').textContent='Não foi possível registrar com segurança qual conta pertence a estes dados locais. Nada foi enviado.';else if(motivo==='dados-locais-alterados')$('#status-sync-ultima').textContent='Os dados locais mudaram durante a sincronização. A versão nova foi preservada; toque em Sincronizar agora para tentar novamente.';else if(motivo==='sessao-alterada')$('#status-sync-ultima').textContent='A conta mudou durante a sincronização. Nenhum dado foi enviado para a nova sessão.';}
async function tentarSincronizarAutomaticamente() {
  const pausaInicial=motivoPausaSincronizacao();
  if(pausaInicial)return{pausado:true,motivo:pausaInicial};
  const s = sincronizacao();
  if (!s || !s.usuarioAtual() || !s.temChaveSincronizacao()) return;
  // Uma sincronização já está rodando: marca para rodar mais uma vez assim que
  // ela terminar, em vez de sobrepor (a trava de reentrância) ou ignorar em
  // silêncio a mudança que acabou de acontecer.
  if (s.status().emAndamento) { sincronizacaoNovamenteSolicitada = true; return {pausado:true,motivo:'em-andamento'}; }
  do {
    const pausaAntes=motivoPausaSincronizacao();if(pausaAntes){sincronizacaoNovamenteSolicitada=false;return{pausado:true,motivo:pausaAntes}}
    sincronizacaoNovamenteSolicitada = false;
    let resultado;
    try { resultado = await s.sincronizarAgora(); }
    catch (erro) { resultado = { ok: false, erro: erro?.message || 'falha inesperada' }; }
    if(resultado?.pausado){if(sincronizacaoNovamenteSolicitada&&!motivoPausaSincronizacao())continue;informarPausaSincronizacao(resultado);return resultado}
    const pausaDepois=motivoPausaSincronizacao();if(pausaDepois)return{pausado:true,motivo:pausaDepois};
    if(!await recarregarEstadoDoArmazenamento())return{pausado:true,motivo:'carregamento-interrompido'};
    if (resultado?.ok) $('#status-sync-ultima').textContent = `Última sincronização: ${formatarData(resultado.quando)}.`;
    else if (resultado?.erro) $('#status-sync-ultima').textContent = `Sincronização parcial: ${resultado.erro}`;
  } while (sincronizacaoNovamenteSolicitada&&!motivoPausaSincronizacao());
}

function atualizarPainelSync() {
  const s = sincronizacao();
  const logado = Boolean(s?.usuarioAtual());
  $('#sync-deslogado').hidden = logado;
  $('#sync-logado').hidden = !logado;
  if (!logado) return;
  $('#status-sync-sessao').textContent = `Conectado como ${s.usuarioAtual().email || 'conta Google'}.`;
  const temChave = s.temChaveSincronizacao();
  $('#sync-pronto').hidden = !temChave;
  if (temChave) { $('#sync-precisa-chave').hidden = true; $('#sync-configurar-chave').hidden = true; return; }
  const uidConsultado=s.usuarioAtual()?.uid;
  s.existeChaveSincronizacaoConfigurada().then(existe => { if(s.usuarioAtual()?.uid!==uidConsultado||s.temChaveSincronizacao())return;$('#sync-precisa-chave').hidden = !existe; $('#sync-configurar-chave').hidden = existe; });
}

$('#form-sync-entrar').addEventListener('submit', async evento => {
  evento.preventDefault();
  const s = sincronizacao(); if (!s) return $('#status-sync-conta').textContent = 'Sincronização indisponível neste navegador.';
  const email = $('#sync-email').value.trim(), senha = $('#sync-senha').value;
  if (!email || !senha) return $('#status-sync-conta').textContent = 'Informe e-mail e senha.';
  try { await s.entrarComEmailSenha(email, senha); $('#status-sync-conta').textContent = ''; $('#sync-senha').value = ''; atualizarPainelSync(); }
  catch (erro) { console.error('Login não realizado:', erro?.code || erro?.name || 'Erro'); $('#status-sync-conta').textContent = 'Não foi possível entrar. Confira o e-mail e a senha.'; }
});
$('#sync-criar-conta').addEventListener('click', async () => {
  const s = sincronizacao(); if (!s) return $('#status-sync-conta').textContent = 'Sincronização indisponível neste navegador.';
  const email = $('#sync-email').value.trim(), senha = $('#sync-senha').value;
  if (!email || senha.length < 6) return $('#status-sync-conta').textContent = 'Informe um e-mail e uma senha com pelo menos 6 caracteres.';
  try { await s.criarContaComEmailSenha(email, senha); $('#status-sync-conta').textContent = ''; $('#sync-senha').value = ''; atualizarPainelSync(); }
  catch (erro) { console.error('Conta não criada:', erro?.code || erro?.name || 'Erro'); $('#status-sync-conta').textContent = 'Não foi possível criar a conta. O e-mail já pode estar em uso, ou a senha é fraca demais.'; }
});
$('#sync-google').addEventListener('click', async () => {
  const s = sincronizacao(); if (!s) return $('#status-sync-conta').textContent = 'Sincronização indisponível neste navegador.';
  try { await s.entrarComGoogle(); $('#status-sync-conta').textContent = ''; atualizarPainelSync(); }
  catch (erro) { console.error('Login com Google não realizado:', erro?.code || erro?.name || 'Erro'); $('#status-sync-conta').textContent = 'Não foi possível entrar com o Google.'; }
});
$('#form-sync-chave').addEventListener('submit', async evento => {
  evento.preventDefault();
  const s = sincronizacao(), frase = $('#sync-chave-frase').value;
  if (!frase) return $('#status-sync-chave').textContent = 'Digite a chave de sincronização.';
  try { await s.desbloquearChaveSincronizacao(frase); $('#sync-chave-frase').value = ''; $('#status-sync-chave').textContent = ''; atualizarPainelSync(); await tentarSincronizarAutomaticamente(); }
  catch (erro) { $('#status-sync-chave').textContent = erro?.message || 'Não foi possível desbloquear a sincronização.'; }
});
$('#form-sync-nova-chave').addEventListener('submit', async evento => {
  evento.preventDefault();
  const s = sincronizacao(), chave = $('#sync-nova-chave').value, confirmacao = $('#sync-confirmar-chave').value;
  if (chave.length < 8 || chave !== confirmacao) return $('#status-sync-nova-chave').textContent = 'Use ao menos 8 caracteres e confirme a mesma chave nos dois campos.';
  try { await s.configurarChaveSincronizacaoPelaPrimeiraVez(chave); $('#sync-nova-chave').value = ''; $('#sync-confirmar-chave').value = ''; $('#status-sync-nova-chave').textContent = ''; atualizarPainelSync(); await tentarSincronizarAutomaticamente(); }
  catch (erro) { console.error('Chave de sincronização não configurada:', erro?.name || 'Erro'); $('#status-sync-nova-chave').textContent = 'Não foi possível criar a chave de sincronização agora.'; }
});
$('#sync-agora').addEventListener('click', async () => { $('#status-sync-ultima').textContent = 'Sincronizando…'; await tentarSincronizarAutomaticamente(); });
$('#sync-sair').addEventListener('click', async () => { await sincronizacao()?.sair(); atualizarPainelSync(); });
$('#modo-somente-local').addEventListener('click', () => { definirModoConta('local'); fecharModal($('#tela-modo-conta')); });
$('#modo-sincronizado').addEventListener('click', () => { definirModoConta('sincronizado'); fecharModal($('#tela-modo-conta')); location.hash = 'sincronizacao'; ativarSecao(); });
addEventListener('online', tentarSincronizarAutomaticamente);
addEventListener('load', () => { const s = sincronizacao(); s?.aoMudarSessao(() => { atualizarPainelSync(); tentarSincronizarAutomaticamente(); }); });

// Só abre o IndexedDB e roda a migração legada do localStorage (uma vez por sessão).
// Precisa concluir ANTES de qualquer operação de criptografia, que depende do banco aberto.
async function garantirBanco() {
  if (estado.bancoInicializado) return;
  const resultado = await armazenamento.inicializar({ chaveAtual: CHAVE, chaveAntiga: CHAVE_ANTIGA, versaoBackup: VERSAO, normalizarRegistro });
  estado.bancoInicializado = true;
  estado.modoArmazenamento = resultado.modo;
  estado.migracaoInicial = resultado.migracao;
}

// Recarrega o estado em memória e a interface a partir do armazenamento local.
// Usado tanto no carregamento inicial quanto depois de uma sincronização bem-sucedida,
// já que sincronizarAgora() grava direto no IndexedDB sem passar pelo estado do script.js.
async function recarregarEstadoDoArmazenamento() {
  const geracao=geracaoCarregamentoDados,registros=await armazenamento.buscarTodos();
  let planoSeguranca=estado.planoSeguranca,caixaAcolhimento=estado.caixaAcolhimento,perfil=estado.perfil,feedbackApoio=estado.feedbackApoio;
  try { planoSeguranca = await armazenamento.buscarPlanoSeguranca(); } catch (erro) { console.error('Plano pessoal indisponível:', erro?.name || 'Erro'); }
  try { caixaAcolhimento = await armazenamento.buscarCaixaAcolhimento(); } catch (erro) { console.error('Caixa indisponível:', erro?.name || 'Erro'); }
  try { perfil = await armazenamento.buscarPerfilAcolhimento(); feedbackApoio = await armazenamento.buscarFeedbackApoio(); } catch (erro) { console.error('Perfil indisponível:', erro?.name || 'Erro'); }
  if(geracao!==geracaoCarregamentoDados||bloqueioAtivo)return false;
  estado.registros=registros;estado.selecionadosRelatorio=new Set(registros.map(r=>r.id));estado.planoSeguranca=planoSeguranca;estado.caixaAcolhimento=caixaAcolhimento;estado.perfil=perfil;estado.feedbackApoio=feedbackApoio;
  preencherPlano(planoSeguranca);preencherCaixa(caixaAcolhimento);preencherPerfil(perfil);preencherNomeRelatorio();
  renderizar();
  return true;
}

async function carregarDados(hashInicial) {
  alternarControlesArmazenamento(false);
  status('Preparando o armazenamento local…');
  await garantirBanco();
  const resultado = { modo: estado.modoArmazenamento, migracao: estado.migracaoInicial };
  $('#limpeza-avancada').hidden=!localStorage.getItem(CHAVE)&&!localStorage.getItem(CHAVE_ANTIGA);
  if(!await recarregarEstadoDoArmazenamento())return;
  mostrarFrase();
  estado.armazenamentoPronto = true;
  alternarControlesArmazenamento(true);
  if(hashInicial){const alvo=document.getElementById(decodeURIComponent(hashInicial.slice(1)));requestAnimationFrame(()=>requestAnimationFrame(()=>alvo?.scrollIntoView({block:'start'})))}
  if (resultado.modo === 'indexeddb') {
    status(resultado.migracao.executada && resultado.migracao.quantidade > 0 ? `${resultado.migracao.quantidade} registro(s) preservado(s) no novo armazenamento local.` : 'Armazenamento local pronto.');
  } else {
    $('#status-audio').textContent='O armazenamento de áudio não está disponível neste navegador. O diário em texto continua funcionando normalmente.';
    status('Não foi possível usar o novo armazenamento neste navegador. Seus dados antigos não foram apagados; o modo de segurança continua ativo. Recomendamos manter um backup.', true);
  }
  mostrarSeletorModoConta();
  tentarSincronizarAutomaticamente();
}

async function inicializarAplicacao() {
  const hashInicial=location.hash;
  const pinAtual=configuracaoPin();
  if(pinAtual){$('#tempo-bloqueio').value=String(pinAtual.minutes||5);const permitidas=new Set(pinAtual.sos||['samu','cvv','contato','whatsapp','respirar']);$$('#config-sos input').forEach(x=>x.checked=permitidas.has(x.value));$('#status-pin').textContent='PIN ativo neste aparelho.';estado.hashInicialPendente=hashInicial;bloquearAgora()}
  else{
    document.documentElement.classList.remove('pre-bloqueado');
    try{await carregarDados(hashInicial)}
    catch(erro){
      if(erro?.name==='CryptoKeyRequiredError'||erro?.name==='CryptoValidationError'){
        bloqueioAtivo=true;document.body.classList.add('bloqueado','sem-rolagem');$('#tela-bloqueio').hidden=false;desabilitarFormularioPin();$('#status-desbloqueio').textContent='Há dados cifrados neste aparelho, mas a configuração necessária para validar o PIN não foi encontrada ou não corresponde ao banco. Para evitar sobrescrever seus registros, o Porto Seguro permaneceu bloqueado e não alterou nenhum dado.';
      }else{console.error('Aplicativo não inicializado:',erro?.name||'Erro');status('Não foi possível preparar o armazenamento local. Nenhum dado foi alterado.',true)}
    }
  }
}

prepararEmocoes();atualizarFiltroEmocoes();inicializarAplicacao();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) addEventListener('load',()=>navigator.serviceWorker.register('./service-worker.js').catch(e=>console.info('Modo offline indisponível.',e)));
