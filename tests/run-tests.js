'use strict';
process.env.TZ='America/Sao_Paulo';
const assert=require('assert'),fs=require('fs'),vm=require('vm'),emocoes=require('../emotions.js'),audioLocal=require('../audio.js');
let total=0;const pendentes=[];function teste(nome,fn){try{fn();total++;process.stdout.write(`✓ ${nome}\n`)}catch(e){process.stderr.write(`✗ ${nome}: ${e.message}\n`);process.exitCode=1}}function testeAsync(nome,fn){let timer;const limite=new Promise((_,rejeitar)=>{timer=setTimeout(()=>rejeitar(new Error('tempo limite excedido')),20000)});pendentes.push(Promise.race([Promise.resolve().then(fn),limite]).finally(()=>clearTimeout(timer)).then(()=>{total++;process.stdout.write(`✓ ${nome}\n`)}).catch(e=>{process.stderr.write(`✗ ${nome}: ${e.message}\n`);process.exitCode=1}))}
const nomes=texto=>emocoes.sugerir(texto).map(x=>x.nome);
const fonteHTML=fs.readFileSync(require.resolve('../index.html'),'utf8'),fonteCSS=fs.readFileSync(require.resolve('../style.css'),'utf8'),fonteAudio=fs.readFileSync(require.resolve('../audio.js'),'utf8'),fonteSync=fs.readFileSync(require.resolve('../sync.js'),'utf8');

teste('menu movel ocupa a linha inteira sem recorte lateral',()=>{assert.match(fonteCSS,/\.topo #menu-principal\{[^}]*flex:0 0 100%;[^}]*min-width:0/);assert.match(fonteCSS,/\.topo #menu-principal\{[^}]*overflow-x:hidden;[^}]*overflow-y:auto/)});
teste('emocoes longas podem quebrar sem alargar a pagina',()=>{assert.match(fonteCSS,/\.sentimentos span\{[^}]*overflow-wrap:anywhere/);assert.match(fonteCSS,/\.intensidades-emocoes label span\{[^}]*overflow-wrap:anywhere/)});
teste('aumento de texto escala unidades rem pela raiz',()=>{assert.match(fonteCSS,/:root\.fonte-grande\{font-size:118\.75%\}/);assert.match(fonteCSS,/body\{[^}]*font:1rem\/1\.55/)});
teste('logo mantem alvo de toque minimo',()=>assert.match(fonteCSS,/\.logo\{[^}]*min-height:44px/));
teste('aviso de backup declara dados que ficam de fora',()=>{assert.match(fonteHTML,/perfil, relat.rios salvos, feedback, fotos e .udios n.o fazem parte dele/);assert.match(fonteHTML,/backup JSON cobre somente di.rio, plano e textos da caixa/)});

teste('vocabulário prático amplo sem depender de número científico exato',()=>assert.ok(emocoes.todas().length>=20&&emocoes.todas().length<=25));
teste('uma emoção',()=>assert.equal(nomes('Estou muito triste hoje.')[0],'Tristeza'));
teste('várias emoções limitadas a três',()=>{const lista=nomes('Estou triste, com medo, ansiedade e sobrecarregada.');assert.equal(lista.length,3);assert.ok(lista.includes('Sobrecarga'))});
teste('texto sem emoção clara',()=>assert.deepEqual(nomes('A mesa está perto da janela.'),[]));
teste('não sei sugere confusão sem afirmar certeza',()=>assert.equal(nomes('Não sei o que sinto e estou perdida.')[0],'Confusão'));
teste('empate é determinístico',()=>assert.deepEqual(nomes('Estou triste e com raiva.').slice(0,2),['Tristeza','Raiva']));
teste('negação simples impede medo',()=>assert.ok(!nomes('Não estou com medo.').includes('Medo')));
teste('negação não apaga outra emoção',()=>assert.deepEqual(nomes('Não estou com medo, mas estou frustrada.'),['Frustração']));
teste('negação não atravessa pontuação',()=>assert.ok(nomes('Não consegui. Fiquei triste.').includes('Tristeza')));
teste('frase ambígua não gera sugestão',()=>assert.deepEqual(nomes('Pode ser que as coisas mudem.'),[]));
teste('texto vazio',()=>assert.deepEqual(nomes('   '),[]));
teste('texto muito grande é limitado com segurança',()=>assert.equal(nomes('x'.repeat(60000)+' ansiedade').length,0));
teste('acentos e caracteres especiais',()=>assert.equal(nomes('Que situação! Sinto muita aversão 🤢.')[0],'Nojo/aversão'));
teste('emoji isolado não é interpretado',()=>assert.deepEqual(nomes('😢😢😢'),[]));
teste('erro de digitação razoável',()=>assert.equal(nomes('Estou anciosa com amanhã.')[0],'Ansiedade'));
teste('expressão composta de frustração',()=>assert.equal(nomes('Tentei várias vezes e não deu certo.')[0],'Frustração'));

const fonte=fs.readFileSync(require.resolve('../script.js'),'utf8');
function declaracao(nome){const inicioAsync=fonte.indexOf(`async function ${nome}`),inicioComum=fonte.indexOf(`function ${nome}`),inicio=inicioAsync>=0?inicioAsync:inicioComum;if(inicio<0)throw Error(`Função ausente: ${nome}`);const abreParametros=fonte.indexOf('(',inicio);let parenteses=0,fechaParametros=-1;for(let i=abreParametros;i<fonte.length;i++){if(fonte[i]==='(')parenteses++;if(fonte[i]===')'&&--parenteses===0){fechaParametros=i;break}}const abre=fonte.indexOf('{',fechaParametros+1);let nivel=0;for(let i=abre;i<fonte.length;i++){if(fonte[i]==='{')nivel++;if(fonte[i]==='}'&&--nivel===0)return fonte.slice(inicio,i+1)}}
const contexto={console,Intl,Date,Set,Map,Number,String,Array,Object,Math,RegExp,crypto:globalThis.crypto,TextEncoder:globalThis.TextEncoder,Uint8Array,btoa:globalThis.btoa,atob:globalThis.atob,ITERACOES_PIN:600000,CAMPOS_PLANO:['sinais','gatilhos','ajuda','piora','lugares','contatos','profissionais','passos']};vm.createContext(contexto);
['dataValida','dataCalendarioValida','dataLocalISO','extrairDataRelatada','normalizarPosCrise','gerarTitulo','normalizarRegistro','sentimentosDoRegistro','criarVersaoHistorico','dataRelatadaNaEdicao','localizarEmocaoInput','temConteudoRegistro','decidirMutacaoAudio','bytesBase64','derivarBitsBrutos','materiaisPinDosBits','derivarMateriaisPin','derivarPin','derivarVerificadorPin','derivarChaveCifragem','juntarLista','resumoEmocoes','calcularPeriodo','registrosSelecionadosRelatorio','escaparHTML','relatorioParaHTML','documentoImpressaoRelatorio','camposBackupMudaram','mesclarPlanoBackup','mesclarCaixaBackup','prepararRegistrosBackup'].forEach(n=>vm.runInContext(declaracao(n),contexto));
teste('data numérica válida',()=>assert.equal(contexto.extrairDataRelatada('Hoje é 28/07/2026.'),'2026-07-28'));
teste('data com prefixo dia',()=>assert.equal(contexto.extrairDataRelatada('Dia 28/07/2026 aconteceu algo.'),'2026-07-28'));
teste('data por extenso com ano',()=>assert.equal(contexto.extrairDataRelatada('Em 28 de julho de 2026 aconteceu algo.'),'2026-07-28'));
teste('data por extenso sem ano não é adivinhada',()=>assert.equal(contexto.extrairDataRelatada('Em 28 de julho aconteceu algo.'),null));
teste('hoje sem data explícita não é convertido',()=>assert.equal(contexto.extrairDataRelatada('Hoje foi horrível.'),null));
teste('data inexistente',()=>assert.equal(contexto.extrairDataRelatada('Hoje é 31/02/2026.'),null));
teste('data inválida',()=>assert.equal(contexto.extrairDataRelatada('Hoje é xx/07/2026.'),null));
teste('data futura explícita é preservada',()=>assert.equal(contexto.extrairDataRelatada('Hoje é 28/07/2099.'),'2099-07-28'));
teste('data antiga explícita é preservada',()=>assert.equal(contexto.extrairDataRelatada('Em 2 de março de 1998 aconteceu algo.'),'1998-03-02'));
teste('data local acompanha o dia exibido na virada UTC',()=>assert.equal(contexto.dataLocalISO('2026-08-08T01:00:00Z'),'2026-08-07'));
teste('período do relatório usa o mesmo fuso da data exibida',()=>{const registro={id:'fuso',createdAt:'2026-08-08T01:00:00Z'},elementosPeriodo={'#relatorio-inicio':{value:'2026-08-07'},'#relatorio-fim':{value:'2026-08-07'},'#relatorio-incluir-pos-crise':{checked:true}};Object.assign(contexto,{estado:{registros:[registro],selecionadosRelatorio:new Set(['fuso'])},$:s=>elementosPeriodo[s]});assert.equal(contexto.registrosSelecionadosRelatorio().length,1);assert.match(contexto.calcularPeriodo([registro]),/07\/08\/2026/)});

const base={id:'antigo',text:'Hoje foi difícil.',createdAt:'2026-08-08T12:00:00Z'};
teste('registro antigo com feeling abre normalmente',()=>assert.deepEqual(contexto.normalizarRegistro({...base,feeling:'Tristeza'}).feelings,['Tristeza']));
teste('registro antigo sem emoção mantém valor legado',()=>assert.deepEqual(contexto.normalizarRegistro(base).feelings,['Ainda não sei dizer']));
teste('emoção personalizada no campo legado é preservada',()=>assert.deepEqual(contexto.normalizarRegistro({...base,feeling:'Inquietação antiga'}).feelings,['Inquietação antiga']));
teste('intensidade legada acompanha emoção ignorando maiúsculas',()=>assert.deepEqual(contexto.normalizarRegistro({...base,feeling:'tristeza',emotionIntensities:{Tristeza:7}}).emotionIntensities,{tristeza:7}));
teste('registro novo pode não ter emoções',()=>assert.deepEqual(contexto.normalizarRegistro({...base,feelings:[]}).feelings,[]));
teste('registro novo aceita várias emoções e personalizada',()=>assert.deepEqual(contexto.normalizarRegistro({...base,feelings:['Tristeza','Inquietação']}).feelings,['Tristeza','Inquietação']));
teste('intensidade individual inválida é descartada',()=>assert.deepEqual(contexto.normalizarRegistro({...base,feelings:['Tristeza'],emotionIntensities:{Tristeza:8,Raiva:20}}).emotionIntensities,{Tristeza:8}));
teste('feedback válido de sugestões é preservado',()=>assert.deepEqual(contexto.normalizarRegistro({...base,feelings:[],emotionSuggestions:[{name:'Medo',response:'nao'}]}).emotionSuggestions,[{name:'Medo',response:'nao'}]));
teste('data relatada impossível importada é descartada',()=>assert.equal(contexto.normalizarRegistro({...base,text:'Sem data explícita.',dataRelatada:'2026-02-31'}).dataRelatada,null));
teste('alias legado reportedDate continua compatível',()=>assert.equal(contexto.normalizarRegistro({...base,reportedDate:'2026-07-28'}).dataRelatada,'2026-07-28'));
teste('edição sem mudar relato preserva data legada e relato alterado recalcula',()=>{const anterior=contexto.normalizarRegistro({...base,text:'  Relato legado.\n',reportedDate:'2026-07-28'});assert.equal(contexto.dataRelatadaNaEdicao(anterior,'Relato legado.'),'2026-07-28');assert.equal(contexto.dataRelatadaNaEdicao(anterior,'Hoje é 03/08/2026.'),'2026-08-03')});
teste('histórico preserva campos emocionais e data anteriores',()=>{const anterior={...base,title:'Antes',feelings:['Tristeza'],feeling:'Tristeza',emotionIntensities:{Tristeza:7},emotionSuggestions:[{name:'Tristeza',response:'sim'}],intensity:6,helped:'Respirar',worsened:'Ruído',transcription:'Texto',audioDuration:12,dataRelatada:'2026-07-28',strategies:['respiração'],postCrisis:{notes:'nota'},updatedAt:'2026-08-08T13:00:00Z'};const versao=contexto.criarVersaoHistorico(anterior);assert.deepEqual(versao.emotionIntensities,{Tristeza:7});assert.deepEqual(versao.emotionSuggestions,[{name:'Tristeza',response:'sim'}]);assert.equal(versao.dataRelatada,'2026-07-28');assert.equal(versao.audioDuration,12);assert.equal(versao.savedAt,anterior.updatedAt)});
teste('edição encontra emoção legada ignorando maiúsculas',()=>{const entrada={value:'Tristeza'};contexto.$$=()=>[entrada];assert.equal(contexto.localizarEmocaoInput('tristeza'),entrada)});
teste('mudar sugestão de Sim para Não desfaz apenas seleção automática',()=>{const input={value:'Medo',checked:false,dataset:{},eventos:0,dispatchEvent(){this.eventos++}},estadoSugestao={sugestoesEmocoesFormulario:[],ultimasSugestoes:[]},c={estado:estadoSugestao,Event:class{},localizarEmocaoInput:()=>input,adicionarEmocaoPersonalizada:()=>input,renderizarSugestoes:()=>{}};vm.createContext(c);vm.runInContext(declaracao('selecionarEmocao'),c);vm.runInContext(declaracao('registrarRespostaSugestao'),c);c.registrarRespostaSugestao('Medo','sim');assert.equal(input.checked,true);assert.equal(input.dataset.selecionadaPorSugestao,'true');c.registrarRespostaSugestao('Medo','nao');assert.equal(input.checked,false);assert.equal(input.dataset.selecionadaPorSugestao,undefined);input.checked=true;c.registrarRespostaSugestao('Medo','sim');c.registrarRespostaSugestao('Medo','nao');assert.equal(input.checked,true)});
testeAsync('verificador v2 do PIN não equivale à chave de cifragem',async()=>{const sal=globalThis.crypto.getRandomValues(new Uint8Array(16)),salBase64=globalThis.btoa(String.fromCharCode(...sal)),materiais=await contexto.derivarMateriaisPin('4826',salBase64,1000),iv=globalThis.crypto.getRandomValues(new Uint8Array(12)),claro=new TextEncoder().encode('segredo');assert.notEqual(materiais.verifier,materiais.hashLegado);const cifrado=await globalThis.crypto.subtle.encrypt({name:'AES-GCM',iv},materiais.chave,claro),verificadorBytes=Uint8Array.from(globalThis.atob(materiais.verifier),c=>c.charCodeAt(0)),raizFalsa=await globalThis.crypto.subtle.importKey('raw',verificadorBytes,'HKDF',false,['deriveKey']),chaveForjada=await globalThis.crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(0),info:new TextEncoder().encode('portoSeguro.cifragem.v1')},raizFalsa,{name:'AES-GCM',length:256},false,['decrypt']);await assert.rejects(globalThis.crypto.subtle.decrypt({name:'AES-GCM',iv},chaveForjada,cifrado),erro=>erro.name==='OperationError');assert.equal(new TextDecoder().decode(await globalThis.crypto.subtle.decrypt({name:'AES-GCM',iv},materiais.chave,cifrado)),'segredo')});
teste('novo PIN persiste verificador separado e não a raiz PBKDF2',()=>{const corpo=declaracao('configurarPin');assert.match(corpo,/configNova=\{salt:salBase64,verifier:materiais\.verifier/);assert.match(corpo,/cryptoVersion:2/);assert.doesNotMatch(corpo,/configNova=\{[^}]*\bhash:/)});
teste('mudança criptográfica do PIN em outra aba bloqueia ou recarrega',()=>{let bloqueios=0,reloads=0,pausas=0;const config={cryptoVersion:2,salt:'sal',verifier:'verificador',iterations:600000,minutes:5},c={JSON,CHAVE_PIN:'pin',ITERACOES_PIN_LEGADO:150000,window:{PortoSeguroSync:{pausarSincronizacao:()=>{pausas++}}},bloquearAgora:()=>{bloqueios++},location:{reload:()=>{reloads++}}};vm.createContext(c);vm.runInContext(declaracao('identidadeCriptograficaPinSerializada'),c);vm.runInContext(declaracao('reagirMudancaPinOutraAba'),c);c.reagirMudancaPinOutraAba({key:'pin',oldValue:null,newValue:JSON.stringify(config)});assert.equal(bloqueios,1);assert.equal(pausas,1);c.reagirMudancaPinOutraAba({key:'pin',oldValue:JSON.stringify(config),newValue:JSON.stringify({...config,minutes:10})});assert.equal(bloqueios,1);c.reagirMudancaPinOutraAba({key:'pin',oldValue:JSON.stringify(config),newValue:null});assert.equal(reloads,1);assert.equal(pausas,2)});

function armazenamentoLocalCompartilhado(dados){return{getItem:chave=>dados.has(chave)?dados.get(chave):null,setItem:(chave,valor)=>dados.set(chave,String(valor)),removeItem:chave=>dados.delete(chave)}}
testeAsync('alteração de PIN falha fechada sem Web Locks',async()=>{const c={navigator:{},NOME_BLOQUEIO_PIN_ENTRE_ABAS:'portoSeguro.pin.v1'};vm.createContext(c);vm.runInContext(declaracao('executarComBloqueioPinEntreAbas'),c);let executou=false;await assert.rejects(c.executarComBloqueioPinEntreAbas(async()=>{executou=true}),erro=>erro.name==='PinCrossTabLockUnavailableError');assert.equal(executou,false)});
function contextoConfigurarPinConcorrente({rotulo,locks,localStorage,garantirBanco,migracoes}){
  const elementos={'#novo-pin':{value:'4826'},'#confirmar-pin':{value:'4826'},'#tempo-bloqueio':{value:'5'},'#status-pin':{textContent:''}},c={console:{error:()=>{}},Promise,Date,JSON,Number,Uint8Array,crypto:globalThis.crypto,navigator:{locks},NOME_BLOQUEIO_PIN_ENTRE_ABAS:'portoSeguro.pin.v1',CHAVE_PIN:'pin',ITERACOES_PIN:600000,operacaoCriptoEmAndamento:false,estado:{modoArmazenamento:'indexeddb'},localStorage,$:seletor=>elementos[seletor],garantirBanco,bytesBase64:()=>`sal-${rotulo}`,derivarMateriaisPin:async()=>({verifier:`verificador-${rotulo}`,chave:`chave-${rotulo}`}),opcoesSOS:()=>({}),armazenamento:{migrarCriptografia:async chave=>{migracoes.push(chave)}},limparTentativasPin:()=>{},setTimeout:()=>{},bloquearAgora:()=>{}};
  vm.createContext(c);vm.runInContext(declaracao('configuracaoPin'),c);vm.runInContext(declaracao('executarComBloqueioPinEntreAbas'),c);vm.runInContext(declaracao('configurarPin'),c);return c
}
testeAsync('duas abas não conseguem configurar PINs diferentes sobre o mesmo banco',async()=>{const dados=new Map(),locks=criarLocksCompartilhados(),entrou=promessaControlada(),liberar=promessaControlada(),migracoes=[],localStorage=armazenamentoLocalCompartilhado(dados),abaA=contextoConfigurarPinConcorrente({rotulo:'A',locks,localStorage,migracoes,garantirBanco:async()=>{entrou.resolver();await liberar.promessa}}),abaB=contextoConfigurarPinConcorrente({rotulo:'B',locks,localStorage,migracoes,garantirBanco:async()=>{}}),primeira=abaA.configurarPin({preventDefault(){}});await entrou.promessa;const segunda=abaB.configurarPin({preventDefault(){}});liberar.resolver();await Promise.all([primeira,segunda]);assert.deepEqual(migracoes,['chave-A']);assert.equal(JSON.parse(localStorage.getItem('pin')).verifier,'verificador-A');assert.match(abaB.$('#status-pin').textContent,/outra aba/)});

function contextoRemoverPinConcorrente({locks,localStorage,garantirBanco,migracoes}){
  const elementos={'#status-pin':{textContent:''},'#status-desbloqueio':{textContent:''},'#tela-bloqueio':{hidden:true}},classes={remove(){}},c={console:{error:()=>{}},Promise,Date,JSON,Error,navigator:{locks},NOME_BLOQUEIO_PIN_ENTRE_ABAS:'portoSeguro.pin.v1',CHAVE_PIN:'pin',ITERACOES_PIN_LEGADO:150000,operacaoCriptoEmAndamento:false,bloqueioAtivo:false,estado:{modoArmazenamento:'indexeddb',armazenamentoPronto:true,hashInicialPendente:null},localStorage,$:seletor=>elementos[seletor],confirm:()=>true,garantirBanco,armazenamento:{migrarCriptografia:async chave=>{migracoes.push(chave)}},limparTentativasPin:()=>{},clearInterval:()=>{},clearTimeout:()=>{},timerBloqueioPin:null,timerBloqueio:null,habilitarFormularioPin:()=>{},document:{body:{classList:classes},documentElement:{classList:classes}},carregarDados:async()=>{},bloquearAgora:async()=>{}};
  vm.createContext(c);vm.runInContext(declaracao('configuracaoPin'),c);vm.runInContext(declaracao('identidadeCriptograficaPinSerializada'),c);vm.runInContext(declaracao('executarComBloqueioPinEntreAbas'),c);vm.runInContext(declaracao('removerPin'),c);return c
}
testeAsync('duas abas removem o PIN com uma única transição para plaintext',async()=>{const config={cryptoVersion:2,salt:'sal',verifier:'verificador',iterations:600000},dados=new Map([['pin',JSON.stringify(config)]]),locks=criarLocksCompartilhados(),entrou=promessaControlada(),liberar=promessaControlada(),migracoes=[],localStorage=armazenamentoLocalCompartilhado(dados),abaA=contextoRemoverPinConcorrente({locks,localStorage,migracoes,garantirBanco:async()=>{entrou.resolver();await liberar.promessa}}),abaB=contextoRemoverPinConcorrente({locks,localStorage,migracoes,garantirBanco:async()=>{}}),primeira=abaA.removerPin();await entrou.promessa;const segunda=abaB.removerPin();liberar.resolver();await Promise.all([primeira,segunda]);assert.deepEqual(migracoes,[null]);assert.equal(localStorage.getItem('pin'),null);assert.match(abaB.$('#status-pin').textContent,/outra aba/)});

function promessaControlada(){let resolver;return{promessa:new Promise(resolve=>{resolver=resolve}),resolver}}
function contextoDesbloqueioPin(promessaMateriais,{definirChaveImpl=null}={}){
  const elementos={'#pin-desbloqueio':{value:'0000'},'#status-desbloqueio':{textContent:''},'#tela-bloqueio':{hidden:false}};let tentativas={tentativas:0,bloqueadoAte:null},derivacoes=0,definicoes=0,bloqueios=0;
  const c={console:{error:()=>{}},Date,Number,Array,Promise,ITERACOES_PIN:600000,ITERACOES_PIN_LEGADO:150000,geracaoCarregamentoDados:0,operacaoCriptoEmAndamento:false,bloqueioAtivo:true,estado:{bancoInicializado:true,modoArmazenamento:'indexeddb'},document:{hidden:false},$:s=>elementos[s]||(elementos[s]={}),configuracaoPin:()=>({salt:'salt',verifier:'correto',iterations:150000,cryptoVersion:2}),base64ComTamanho:()=>true,estadoTentativasPin:()=>tentativas,salvarTentativasPin:valor=>{tentativas=valor},duracaoBloqueioPin:()=>0,mostrarBloqueioPin:()=>{},desabilitarFormularioPin:()=>{},habilitarFormularioPin:()=>{},verificarBloqueioPin:()=>{},limparTentativasPin:()=>{},derivarMateriaisPin:()=>{derivacoes++;return promessaMateriais},desbloqueioCancelado:geracao=>geracao!==c.geracaoCarregamentoDados||c.document.hidden===true,armazenamento:{definirChave:async chave=>{definicoes++;return definirChaveImpl?.(chave)}},bloquearAgora:async()=>{bloqueios++;c.geracaoCarregamentoDados++;c.bloqueioAtivo=true},metricas:()=>({tentativas,derivacoes,definicoes,bloqueios})};
  vm.createContext(c);vm.runInContext(declaracao('desbloquear'),c);return c;
}
testeAsync('desbloqueio aceita somente uma derivação concorrente',async()=>{const espera=promessaControlada(),c=contextoDesbloqueioPin(espera.promessa),primeira=c.desbloquear({preventDefault(){}}),segunda=c.desbloquear({preventDefault(){}});assert.equal(c.metricas().derivacoes,1);espera.resolver({verifier:'errado',hashLegado:'errado',chave:{}});await Promise.all([primeira,segunda]);assert.equal(c.metricas().tentativas.tentativas,1);assert.equal(c.operacaoCriptoEmAndamento,false)});
testeAsync('bloqueio durante KDF cancela o desbloqueio antes de definir a chave',async()=>{const espera=promessaControlada(),c=contextoDesbloqueioPin(espera.promessa),tentativa=c.desbloquear({preventDefault(){}});c.document.hidden=true;await c.bloquearAgora();espera.resolver({verifier:'correto',hashLegado:'legado',chave:{}});await tentativa;assert.equal(c.metricas().definicoes,0);assert.equal(c.bloqueioAtivo,true);assert.equal(c.$('#tela-bloqueio').hidden,false);assert.equal(c.operacaoCriptoEmAndamento,false)});
testeAsync('bloqueio enquanto a chave é instalada cancela o desbloqueio tardio',async()=>{let c;c=contextoDesbloqueioPin(Promise.resolve({verifier:'correto',hashLegado:'legado',chave:{}}),{definirChaveImpl:async()=>{await c.bloquearAgora()}});await c.desbloquear({preventDefault(){}});assert.equal(c.metricas().definicoes,1);assert.ok(c.metricas().bloqueios>=2);assert.equal(c.bloqueioAtivo,true);assert.equal(c.$('#tela-bloqueio').hidden,false);assert.equal(c.operacaoCriptoEmAndamento,false)});

testeAsync('falha de recarga após remover PIN informa o estado plaintext real',async()=>{let config={cryptoVersion:2},bloqueioAtivo=true;const elementos={'#status-pin':{textContent:''},'#status-desbloqueio':{textContent:''},'#tela-bloqueio':{hidden:false}},classes={remove(){}},c={console:{error:()=>{}},Promise,Error,CHAVE_PIN:'pin',operacaoCriptoEmAndamento:false,estado:{modoArmazenamento:'indexeddb',armazenamentoPronto:false,hashInicialPendente:null},configuracaoPin:()=>config,identidadeCriptograficaPinSerializada:valor=>valor,executarComBloqueioPinEntreAbas:async operacao=>operacao(),confirm:()=>true,garantirBanco:async()=>{},armazenamento:{migrarCriptografia:async()=>{}},localStorage:{getItem:()=>config?JSON.stringify(config):null,removeItem:()=>{config=null}},limparTentativasPin:()=>{},clearInterval:()=>{},clearTimeout:()=>{},timerBloqueioPin:null,timerBloqueio:null,habilitarFormularioPin:()=>{},document:{body:{classList:classes},documentElement:{classList:classes}},$:s=>elementos[s]||(elementos[s]={}),carregarDados:async()=>{throw new Error('falha de tela')},bloquearAgora:async()=>{throw new Error('não deve tentar relock sem configuração')}};Object.defineProperty(c,'bloqueioAtivo',{get:()=>bloqueioAtivo,set:valor=>{bloqueioAtivo=valor},configurable:true});vm.createContext(c);vm.runInContext(declaracao('removerPin'),c);await c.removerPin();assert.equal(config,null);assert.equal(bloqueioAtivo,false);assert.equal(elementos['#tela-bloqueio'].hidden,true);assert.match(elementos['#status-pin'].textContent,/PIN foi removido.*sem criptografia.*Recarregue/s)});

testeAsync('sincronização automática é barrada por bloqueio e modo de compatibilidade',async()=>{let inicializacoes=0;const c={bloqueioAtivo:true,estado:{armazenamentoPronto:true,modoArmazenamento:'indexeddb'},sincronizacao:()=>{inicializacoes++},sincronizacaoNovamenteSolicitada:false};vm.createContext(c);vm.runInContext(declaracao('motivoPausaSincronizacao'),c);vm.runInContext(declaracao('tentarSincronizarAutomaticamente'),c);assert.equal((await c.tentarSincronizarAutomaticamente()).motivo,'bloqueado');c.bloqueioAtivo=false;c.estado.armazenamentoPronto=false;assert.equal((await c.tentarSincronizarAutomaticamente()).motivo,'armazenamento-nao-pronto');c.estado.armazenamentoPronto=true;c.estado.modoArmazenamento='localStorage';assert.equal((await c.tentarSincronizarAutomaticamente()).motivo,'modo-compatibilidade');assert.equal(inicializacoes,0);assert.match(declaracao('bloquearAgora'),/pausarSincronizacao/);assert.match(declaracao('recarregarEstadoDoArmazenamento'),/geracao!==geracaoCarregamentoDados\|\|bloqueioAtivo/)});
testeAsync('falha inesperada do motor de sync é informada sem rejeição não tratada',async()=>{const statusSync={textContent:''},s={usuarioAtual:()=>({uid:'u'}),temChaveSincronizacao:()=>true,status:()=>({emAndamento:false}),sincronizarAgora:async()=>{throw new Error('storage indisponível')}};const c={bloqueioAtivo:false,estado:{armazenamentoPronto:true,modoArmazenamento:'indexeddb'},sincronizacao:()=>s,sincronizacaoNovamenteSolicitada:false,recarregarEstadoDoArmazenamento:async()=>true,$:()=>statusSync,formatarData:()=>''};vm.createContext(c);vm.runInContext(declaracao('motivoPausaSincronizacao'),c);vm.runInContext(declaracao('tentarSincronizarAutomaticamente'),c);const resultado=await c.tentarSincronizarAutomaticamente();assert.equal(resultado,undefined);assert.match(statusSync.textContent,/Sincronização parcial: storage indisponível/)});

function criarStreamAudioTeste(){
  const eventos=new Map(),faixa={paradas:0,stop(){this.paradas++},addEventListener(nome,fn){eventos.set(nome,fn)},emitir(nome){eventos.get(nome)?.()}};
  return{faixa,getTracks:()=>[faixa]};
}
function criarMediaRecorderTeste(tipos=['audio/webm'],{stopDiferido=false}={}){
  class MediaRecorderTeste{
    constructor(stream,opcoes={}){this.stream=stream;this.opcoes=opcoes;this.mimeType=opcoes.mimeType||'audio/webm';this.state='inactive';this.paradas=0;MediaRecorderTeste.instancias.push(this)}
    start(fatia){this.fatia=fatia;this.state='recording'}
    stop(){if(this.state==='inactive')return;this.paradas++;this.state='inactive';if(!stopDiferido)this.onstop?.()}
    concluirStop(){this.onstop?.()}
    emitir(blob){this.ondataavailable?.({data:blob})}
    falhar(erro){this.onerror?.({error:erro})}
  }
  MediaRecorderTeste.instancias=[];
  MediaRecorderTeste.isTypeSupported=tipo=>tipos.includes(tipo);
  return MediaRecorderTeste;
}
function criarRelogioAudio(inicial=1000){
  let agora=inicial,proximo=0;const tarefas=new Map(),cancelados=[];
  return{agora:()=>agora,agendar:fn=>{const id=++proximo;tarefas.set(id,fn);return id},cancelar:id=>{cancelados.push(id);tarefas.delete(id)},avancar:ms=>{agora+=ms;[...tarefas.values()].forEach(fn=>fn())},cancelados};
}

teste('inicializar controlador não solicita permissão de microfone',()=>{let pedidos=0;const MediaRecorderTeste=criarMediaRecorderTeste(),controlador=audioLocal.criarControlador({mediaDevices:{getUserMedia:async()=>{pedidos++;return criarStreamAudioTeste()}},MediaRecorderClasse:MediaRecorderTeste});assert.equal(pedidos,0);assert.equal(controlador.estado(),'idle');assert.equal(controlador.estaAtivo(),false)});
testeAsync('iniciar pede permissão uma vez e ignora duplo clique',async()=>{let pedidos=0,resolverPedido;const stream=criarStreamAudioTeste(),MediaRecorderTeste=criarMediaRecorderTeste(),permissao=new Promise(resolve=>{resolverPedido=resolve}),controlador=audioLocal.criarControlador({mediaDevices:{getUserMedia:async opcoes=>{pedidos++;assert.deepEqual(opcoes,{audio:true});return permissao}},MediaRecorderClasse:MediaRecorderTeste});const primeiro=controlador.iniciar();assert.equal(controlador.estado(),'requesting');assert.equal(await controlador.iniciar(),false);assert.equal(pedidos,1);resolverPedido(stream);assert.equal(await primeiro,true);assert.equal(controlador.estado(),'recording');assert.equal(MediaRecorderTeste.instancias.length,1);assert.equal(MediaRecorderTeste.instancias[0].fatia,1000);controlador.liberar();assert.equal(stream.faixa.paradas,1)});
testeAsync('eventos atrasados de gravação liberada não afetam a nova sessão',async()=>{const streamAntigo=criarStreamAudioTeste(),streamNovo=criarStreamAudioTeste(),streams=[streamAntigo,streamNovo],MediaRecorderTeste=criarMediaRecorderTeste(['audio/webm'],{stopDiferido:true});let pedidos=0,prontos=[],erros=0,descartes=0;const controlador=audioLocal.criarControlador({mediaDevices:{getUserMedia:async()=>streams[pedidos++]},MediaRecorderClasse:MediaRecorderTeste,aoPronto:resultado=>prontos.push(resultado),aoErro:()=>erros++,aoDescartar:()=>descartes++});assert.equal(await controlador.iniciar(),true);const gravadorAntigo=MediaRecorderTeste.instancias[0];gravadorAntigo.emitir(new Blob(['antigo'],{type:'audio/webm'}));controlador.liberar();assert.equal(controlador.estado(),'idle');assert.equal(streamAntigo.faixa.paradas,1);assert.equal(await controlador.iniciar(),true);const gravadorNovo=MediaRecorderTeste.instancias[1];gravadorNovo.emitir(new Blob(['novo'],{type:'audio/webm'}));gravadorAntigo.emitir(new Blob(['atrasado'],{type:'audio/webm'}));const falhaAntiga=new Error('evento antigo');gravadorAntigo.falhar(falhaAntiga);streamAntigo.faixa.emitir('ended');gravadorAntigo.concluirStop();assert.equal(controlador.estado(),'recording');assert.equal(controlador.estaAtivo(),true);assert.equal(gravadorNovo.state,'recording');assert.equal(streamNovo.faixa.paradas,0);assert.equal(prontos.length,0);assert.equal(erros,0);assert.equal(descartes,0);assert.equal(controlador.parar('manual'),true);assert.equal(controlador.estado(),'stopping');gravadorNovo.concluirStop();assert.equal(controlador.estado(),'ready');assert.equal(prontos.length,1);assert.equal(await prontos[0].blob.text(),'novo');assert.equal(streamNovo.faixa.paradas,1);assert.equal(erros,0);assert.equal(descartes,0)});
testeAsync('track encerrada com recorder inactive espera chunk final e onstop',async()=>{const stream=criarStreamAudioTeste(),MediaRecorderTeste=criarMediaRecorderTeste(),adiamentos=new Map(),cancelados=[];let proximoAdiamento=0,prontos=[],erros=0;const controlador=audioLocal.criarControlador({mediaDevices:{getUserMedia:async()=>stream},MediaRecorderClasse:MediaRecorderTeste,adiar:(fn,ms)=>{assert.equal(ms,500);const id=++proximoAdiamento;adiamentos.set(id,fn);return id},cancelarAdiamento:id=>{cancelados.push(id);adiamentos.delete(id)},aoPronto:resultado=>prontos.push(resultado),aoErro:()=>erros++});assert.equal(await controlador.iniciar(),true);const gravador=MediaRecorderTeste.instancias[0];gravador.emitir(new Blob(['início-'],{type:'audio/webm'}));gravador.state='inactive';stream.faixa.emitir('ended');assert.equal(controlador.estado(),'stopping');assert.equal(prontos.length,0);assert.equal(adiamentos.size,1);const fallback=[...adiamentos.values()][0];gravador.emitir(new Blob(['fim'],{type:'audio/webm'}));assert.equal(prontos.length,0);gravador.concluirStop();assert.equal(controlador.estado(),'ready');assert.equal(prontos.length,1);assert.equal(await prontos[0].blob.text(),'início-fim');assert.equal(prontos[0].motivo,'interrompida');assert.equal(stream.faixa.paradas,1);assert.equal(erros,0);assert.equal(adiamentos.size,0);assert.equal(cancelados.length,1);fallback();assert.equal(prontos.length,1);assert.equal(controlador.estado(),'ready')});
testeAsync('parar desliga o microfone antes de um evento onstop tardio',async()=>{const stream=criarStreamAudioTeste(),MediaRecorderTeste=criarMediaRecorderTeste(['audio/webm'],{stopDiferido:true});let pronto;const controlador=audioLocal.criarControlador({mediaDevices:{getUserMedia:async()=>stream},MediaRecorderClasse:MediaRecorderTeste,aoPronto:resultado=>{pronto=resultado}});await controlador.iniciar();const gravador=MediaRecorderTeste.instancias[0];gravador.emitir(new Blob(['fala'],{type:'audio/webm'}));assert.equal(controlador.parar('manual'),true);assert.equal(controlador.estado(),'stopping');assert.equal(stream.faixa.paradas,1);assert.equal(pronto,undefined);gravador.concluirStop();assert.equal(controlador.estado(),'ready');assert.equal(await pronto.blob.text(),'fala')});
testeAsync('watchdog conclui a prévia se o navegador não entregar onstop',async()=>{const stream=criarStreamAudioTeste(),MediaRecorderTeste=criarMediaRecorderTeste(['audio/webm'],{stopDiferido:true});let pronto,fallback;const controlador=audioLocal.criarControlador({mediaDevices:{getUserMedia:async()=>stream},MediaRecorderClasse:MediaRecorderTeste,adiar:(fn,ms)=>{assert.equal(ms,5000);fallback=fn;return 1},cancelarAdiamento:()=>{},aoPronto:resultado=>{pronto=resultado}});await controlador.iniciar();const gravador=MediaRecorderTeste.instancias[0];gravador.emitir(new Blob(['trecho recuperado'],{type:'audio/webm'}));controlador.parar('manual');assert.equal(controlador.estado(),'stopping');fallback();assert.equal(controlador.estado(),'ready');assert.equal(await pronto.blob.text(),'trecho recuperado')});
testeAsync('parar produz Blob, duração e encerra faixas e timer',async()=>{const stream=criarStreamAudioTeste(),MediaRecorderTeste=criarMediaRecorderTeste(),relogio=criarRelogioAudio(),tempos=[];let pronto;const controlador=audioLocal.criarControlador({mediaDevices:{getUserMedia:async()=>stream},MediaRecorderClasse:MediaRecorderTeste,agora:relogio.agora,agendar:relogio.agendar,cancelarAgendamento:relogio.cancelar,aoTempo:valor=>tempos.push(valor),aoPronto:resultado=>{pronto=resultado}});assert.equal(await controlador.iniciar(),true);const gravador=MediaRecorderTeste.instancias[0];gravador.emitir(new Blob(['fala'],{type:'audio/webm'}));relogio.avancar(34000);assert.equal(controlador.parar('manual'),true);assert.equal(controlador.estado(),'ready');assert.equal(pronto.duracao,34);assert.equal(pronto.mimeType,'audio/webm');assert.equal(pronto.motivo,'manual');assert.equal(await pronto.blob.text(),'fala');assert.equal(stream.faixa.paradas,1);assert.ok(relogio.cancelados.length>=1);assert.ok(tempos.includes(34))});
testeAsync('descartar gravação ativa não entrega Blob e libera microfone',async()=>{const stream=criarStreamAudioTeste(),MediaRecorderTeste=criarMediaRecorderTeste();let prontos=0,descartes=0;const controlador=audioLocal.criarControlador({mediaDevices:{getUserMedia:async()=>stream},MediaRecorderClasse:MediaRecorderTeste,aoPronto:()=>prontos++,aoDescartar:()=>descartes++});await controlador.iniciar();MediaRecorderTeste.instancias[0].emitir(new Blob(['rascunho'],{type:'audio/webm'}));assert.equal(controlador.descartar(),true);assert.equal(controlador.estado(),'idle');assert.equal(prontos,0);assert.equal(descartes,1);assert.equal(stream.faixa.paradas,1)});
testeAsync('permissão negada não insiste e retorna mensagem simples',async()=>{let pedidos=0,falha;const erro=new Error('negado');erro.name='NotAllowedError';const controlador=audioLocal.criarControlador({mediaDevices:{getUserMedia:async()=>{pedidos++;throw erro}},MediaRecorderClasse:criarMediaRecorderTeste(),aoErro:resultado=>{falha=resultado}});assert.equal(await controlador.iniciar(),false);assert.equal(pedidos,1);assert.equal(controlador.estado(),'idle');assert.equal(falha.erro.name,'NotAllowedError');assert.match(falha.mensagem,/Permissão do microfone não concedida/)});
testeAsync('falta de suporte não tenta abrir microfone',async()=>{let erros=0;const controlador=audioLocal.criarControlador({mediaDevices:{},MediaRecorderClasse:false,aoErro:({erro})=>{erros++;assert.equal(erro.name,'NotSupportedError')}});assert.equal(await controlador.iniciar(),false);assert.equal(erros,1);assert.equal(controlador.estado(),'idle')});
teste('validação rejeita Blob vazio, grande ou que não seja áudio',()=>{assert.equal(audioLocal.LIMITE_BYTES,8_000_000);assert.throws(()=>audioLocal.validarBlob(new Blob([])),erro=>erro.name==='EmptyAudioError');assert.throws(()=>audioLocal.validarBlob(new Blob(['abc'],{type:'audio/webm'}),2),erro=>erro.name==='AudioTooLargeError');assert.throws(()=>audioLocal.validarBlob(new Blob(['abc'],{type:'text/plain'})),erro=>erro.name==='InvalidAudioError');assert.equal(audioLocal.validarBlob(new Blob(['ok'],{type:'audio/ogg'})),true)});
testeAsync('controlador reporta captura vazia e limite de tamanho',async()=>{const streamVazio=criarStreamAudioTeste(),RecorderVazio=criarMediaRecorderTeste();let erroVazio;const vazio=audioLocal.criarControlador({mediaDevices:{getUserMedia:async()=>streamVazio},MediaRecorderClasse:RecorderVazio,aoErro:({erro})=>{erroVazio=erro}});await vazio.iniciar();vazio.parar();assert.equal(erroVazio.name,'EmptyAudioError');assert.equal(streamVazio.faixa.paradas,1);const streamGrande=criarStreamAudioTeste(),RecorderGrande=criarMediaRecorderTeste();let erroGrande,prontos=0;const grande=audioLocal.criarControlador({mediaDevices:{getUserMedia:async()=>streamGrande},MediaRecorderClasse:RecorderGrande,limiteBytes:2,aoErro:({erro})=>{erroGrande=erro},aoPronto:()=>prontos++});await grande.iniciar();RecorderGrande.instancias[0].emitir(new Blob(['abc'],{type:'audio/webm'}));assert.equal(erroGrande.name,'AudioTooLargeError');assert.equal(prontos,0);assert.equal(grande.estado(),'idle');assert.equal(streamGrande.faixa.paradas,1)});
testeAsync('limite de duração para automaticamente e preserva trecho válido',async()=>{const stream=criarStreamAudioTeste(),MediaRecorderTeste=criarMediaRecorderTeste(),relogio=criarRelogioAudio();let pronto;const controlador=audioLocal.criarControlador({mediaDevices:{getUserMedia:async()=>stream},MediaRecorderClasse:MediaRecorderTeste,agora:relogio.agora,agendar:relogio.agendar,cancelarAgendamento:relogio.cancelar,limiteSegundos:2,aoPronto:resultado=>{pronto=resultado}});await controlador.iniciar();MediaRecorderTeste.instancias[0].emitir(new Blob(['trecho'],{type:'audio/webm'}));relogio.avancar(2500);assert.equal(controlador.estado(),'ready');assert.equal(pronto.duracao,2);assert.equal(pronto.motivo,'limite-duracao');assert.equal(stream.faixa.paradas,1)});
teste('seleção de MIME respeita suporte e ordem segura',()=>{const suporte={isTypeSupported:tipo=>['audio/ogg;codecs=opus','audio/mp4'].includes(tipo)};assert.equal(audioLocal.escolherMimeType(suporte),'audio/ogg;codecs=opus');assert.equal(audioLocal.escolherMimeType({isTypeSupported:()=>false}),'');assert.equal(audioLocal.escolherMimeType(null),'');assert.equal(audioLocal.formatarDuracao(34),'00:34');assert.equal(audioLocal.formatarDuracao(300),'05:00')});
teste('helper permite texto, áudio ou combinação e rejeita registro vazio',()=>{assert.equal(contexto.temConteudoRegistro('somente texto'),true);assert.equal(contexto.temConteudoRegistro('',{pendente:true}),true);assert.equal(contexto.temConteudoRegistro('texto',{pendente:true}),true);assert.equal(contexto.temConteudoRegistro('',{existente:true}),true);assert.equal(contexto.temConteudoRegistro('',{existente:true,remover:true}),false);assert.equal(contexto.temConteudoRegistro('   '),false)});
teste('decisão de áudio distingue manter, substituir e remover',()=>{assert.equal(contexto.decidirMutacaoAudio({existente:true}),'manter');assert.equal(contexto.decidirMutacaoAudio({pendente:true}),'substituir');assert.equal(contexto.decidirMutacaoAudio({pendente:true,existente:true,remover:true}),'substituir');assert.equal(contexto.decidirMutacaoAudio({existente:true,remover:true}),'remover');assert.equal(contexto.decidirMutacaoAudio({}),'manter')});
teste('registro legado sem áudio continua compatível',()=>{const legado=contexto.normalizarRegistro(base),comAudio=contexto.normalizarRegistro({...base,audioDuration:12}),invalido=contexto.normalizarRegistro({...base,audioDuration:-1});assert.equal(legado.audioDuration,null);assert.equal(legado.transcription,'');assert.equal(comAudio.audioDuration,12);assert.equal(invalido.audioDuration,null)});
teste('etapa de áudio não contém reconhecimento ou transcrição automática',()=>{const fontes=`${fonteAudio}\n${fonte}\n${fonteHTML}`;assert.doesNotMatch(fontes,/\b(?:webkit)?SpeechRecognition\b/i);assert.doesNotMatch(fontes,/id=["']transcrever-audio["']/i);assert.match(fonteHTML,/não é transcrito nem enviado a serviços externos/i)});
teste('reprodução de áudio é exclusiva e bloqueada enquanto o microfone está ativo',()=>{
  const statusAudio={textContent:''},estadoPlayer={controladorAudio:{estaAtivo:()=>false},playerAtivo:null},contextoPlayer={estado:estadoPlayer,$:()=>statusAudio};
  const criarPlayer=()=>{const eventos={};return{pausado:false,atributos:{},setAttribute(nome,valor){this.atributos[nome]=valor},addEventListener(nome,fn){eventos[nome]=fn},pause(){this.pausado=true;eventos.pause?.()},emitir(nome){eventos[nome]?.()}}};
  vm.createContext(contextoPlayer);vm.runInContext(declaracao('configurarPlayerExclusivo'),contextoPlayer);
  const primeiro=criarPlayer(),segundo=criarPlayer(),bloqueado=criarPlayer();contextoPlayer.configurarPlayerExclusivo(primeiro,'Primeiro áudio');contextoPlayer.configurarPlayerExclusivo(segundo,'Segundo áudio');contextoPlayer.configurarPlayerExclusivo(bloqueado,'Áudio bloqueado');
  primeiro.emitir('play');assert.equal(estadoPlayer.playerAtivo,primeiro);segundo.emitir('play');assert.equal(primeiro.pausado,true);assert.equal(estadoPlayer.playerAtivo,segundo);assert.equal(segundo.atributos['aria-label'],'Segundo áudio');
  estadoPlayer.controladorAudio.estaAtivo=()=>true;bloqueado.emitir('play');assert.equal(bloqueado.pausado,true);assert.equal(estadoPlayer.playerAtivo,segundo);assert.match(statusAudio.textContent,/Finalize a gravação/);
});
teste('cancelar edição não persiste e descreve corretamente retry de remoção',()=>{
  const estadoCancelamento={audioRetryRegistroId:'registro',audioRetryAcao:'remover'},mensagens=[],contextoCancelamento={estado:estadoCancelamento,limparFormulario:()=>{estadoCancelamento.audioRetryRegistroId=null;estadoCancelamento.audioRetryAcao=null},status:texto=>mensagens.push(texto)};
  vm.createContext(contextoCancelamento);vm.runInContext(declaracao('cancelarEdicao'),contextoCancelamento);contextoCancelamento.cancelarEdicao();
  assert.equal(estadoCancelamento.audioRetryRegistroId,null);assert.match(mensagens[0],/tentativa de remoção foi cancelada/);assert.match(mensagens[0],/áudio anterior foram preservados/);
});

teste('relatório sem emoções é neutro',()=>assert.match(contexto.resumoEmocoes([{feelings:[]}]),/Não houve emoções nomeadas/));
teste('relatório com uma emoção usa síntese e contagem',()=>assert.match(contexto.resumoEmocoes([{feelings:['Tristeza']}]),/tristeza aparece.*Tristeza: 1 de 1/s));
teste('relatório com várias emoções não diagnostica',()=>{const t=contexto.resumoEmocoes([{feelings:['Tristeza','Ansiedade']},{feelings:['Tristeza']}]);assert.match(t,/Tristeza: 2 de 2/);assert.match(t,/não constitui diagnóstico/i)});
teste('impressão semântica cria títulos, escapa conteúdo e não inclui controles',()=>{const html=contexto.documentoImpressaoRelatorio('RELATÓRIO RESUMIDO\n\n1. IDENTIFICAÇÃO\nTexto <privado> & seguro','Psicólogo(a)');assert.match(html,/<h1>RELATÓRIO RESUMIDO<\/h1>/);assert.match(html,/<h2>1\. IDENTIFICAÇÃO<\/h2>/);assert.match(html,/&lt;privado&gt; &amp; seguro/);assert.match(html,/@page\{size:A4/);assert.match(html,/break-after:avoid-page/);assert.doesNotMatch(html,/<(?:button|input|textarea|nav)\b/i)});
teste('mesclar plano preserva campos locais, preenche vazios e marca a alteração',()=>{const local={id:'plano-pessoal',sinais:'local',gatilhos:'',updatedAt:'2026-08-08T12:00:00Z'},backup={id:'plano-pessoal',sinais:'backup antigo',gatilhos:'gatilho do backup',updatedAt:'2026-08-01T12:00:00Z'},mesclado=contexto.mesclarPlanoBackup(local,backup,false);assert.equal(mesclado.sinais,'local');assert.equal(mesclado.gatilhos,'gatilho do backup');assert.notEqual(mesclado.updatedAt,local.updatedAt);assert.equal(contexto.dataValida(mesclado.updatedAt),true);assert.equal(contexto.mesclarPlanoBackup(local,backup,true).sinais,'backup antigo')});
teste('mesclar plano idêntico preserva o carimbo local',()=>{const local={id:'plano-pessoal',sinais:'igual',updatedAt:'2026-08-08T12:00:00Z'},backup={id:'plano-pessoal',sinais:'igual',updatedAt:'2026-08-01T12:00:00Z'};assert.equal(contexto.mesclarPlanoBackup(local,backup,false).updatedAt,local.updatedAt)});
teste('mesclar caixa preserva mídia local e marca textos preenchidos',()=>{const foto={tipo:'local'},local={id:'minha-caixa',mensagem:'local',funciona:'',photo:foto,updatedAt:'2026-08-08T12:00:00Z'},backup={id:'minha-caixa',mensagem:'backup antigo',funciona:'apoio do backup',updatedAt:'2026-08-01T12:00:00Z'},mesclada=contexto.mesclarCaixaBackup(local,backup,false),substituida=contexto.mesclarCaixaBackup(local,backup,true);assert.equal(mesclada.mensagem,'local');assert.equal(mesclada.funciona,'apoio do backup');assert.equal(mesclada.photo,foto);assert.notEqual(mesclada.updatedAt,local.updatedAt);assert.equal(contexto.dataValida(mesclada.updatedAt),true);assert.equal(substituida.mensagem,'backup antigo');assert.equal(substituida.photo,foto)});
teste('mesclar caixa idêntica preserva o carimbo local',()=>{const local={id:'minha-caixa',mensagem:'igual',funciona:'',updatedAt:'2026-08-08T12:00:00Z'},backup={id:'minha-caixa',mensagem:'igual',funciona:'',updatedAt:'2026-08-01T12:00:00Z'};assert.equal(contexto.mesclarCaixaBackup(local,backup,false).updatedAt,local.updatedAt)});
teste('substituir o diário pelo backup marca o conteúdo como restauração local',()=>{const registro={id:'r',updatedAt:'2026-08-01T12:00:00Z'},instante='2026-08-09T16:00:00.000Z';assert.equal(contexto.prepararRegistrosBackup([registro],true,instante)[0].updatedAt,instante);assert.equal(contexto.prepararRegistrosBackup([registro],false,instante)[0].updatedAt,registro.updatedAt)});

const elementos={'#resposta-ia-colada':{value:'Antes\n```json\n{"mudancas":"Texto revisado","risco":"Risco externo","desconhecido":"x"}\n```\nDepois'},'#status-prompt-ia':{textContent:''},'#status-relatorio':{textContent:''},'#texto-relatorio-editavel':{value:''},'#relatorio-incluir-citacoes':{checked:false},'#tela-prompt-ia':{},'#contador-palavras-relatorio':{}},estado={dadosRelatorioAtual:{identificacao:'ID',clinico:'C',emocoes:'Contagem local',mudancas:'Bruto',risco:'Risco local'},relatorioAtual:{registros:[]},registros:[]};
Object.assign(contexto,{estado,$:s=>elementos[s],$$:()=>[],payloadSecoesIA:d=>{const{identificacao,clinico,emocoes,...resto}=d;return{...resto,contextoEmocional:emocoes}},montarRelatorioResumido:d=>`${d.mudancas}|${d.risco}|${d.emocoes}`,montarCitacoes:()=>'',atualizarContadorPalavras:()=>{},fecharModal:()=>{}});vm.runInContext(declaracao('aplicarRespostaIA'),contexto);
teste('IA aceita JSON dentro de Markdown e texto externo',()=>{contexto.aplicarRespostaIA();assert.match(elementos['#texto-relatorio-editavel'].value,/Texto revisado/)});
teste('IA ignora campo desconhecido',()=>assert.ok(!('desconhecido' in estado.dadosRelatorioAtual)));
teste('IA não substitui risco local',()=>assert.equal(estado.dadosRelatorioAtual.risco,'Risco local'));
teste('IA não substitui contagens emocionais locais',()=>assert.equal(estado.dadosRelatorioAtual.emocoes,'Contagem local'));
teste('JSON parcial mantém campos locais ausentes',()=>assert.equal(estado.dadosRelatorioAtual.risco,'Risco local'));
teste('JSON inválido usa fallback sem alterar dados',()=>{elementos['#resposta-ia-colada'].value='{inválido';const antes=estado.dadosRelatorioAtual.mudancas;contexto.aplicarRespostaIA();assert.equal(estado.dadosRelatorioAtual.mudancas,antes)});

const fonteSyncTeste=fonteSync.replace(/import\s+[\s\S]*?\s+from\s+'https:\/\/[^']+';\s*/g,'').replace('const ITERACOES_SINCRONIZACAO = 600000;','const ITERACOES_SINCRONIZACAO = 1000;');
function criarSyncTeste({storage,getDocImpl,getDocsImpl,setDocImpl,uid='usuario-teste',dadosIniciais=[],dadosCompartilhados=null,aoSetItem}={}){
  const auth={currentUser:{uid,email:'teste@example.com'}},callbacksAuth=[],dadosLocais=dadosCompartilhados||new Map(dadosIniciais),metricas={getDocs:0,setDoc:0,setDocs:[],estadoSyncGravado:0};
  if(dadosCompartilhados)for(const [chave,valor] of dadosIniciais)if(!dadosLocais.has(chave))dadosLocais.set(chave,valor);
  const contextoSync={window:{},location:{hostname:'example.test'},localStorage:{getItem:chave=>dadosLocais.get(chave)||null,setItem:(chave,valor)=>{aoSetItem?.(chave,valor);dadosLocais.set(chave,String(valor));if(chave.startsWith('portoSeguro.syncEstado.v1.'))metricas.estadoSyncGravado++},removeItem:chave=>dadosLocais.delete(chave)},console:{error:()=>{},info:()=>{}},crypto:globalThis.crypto,TextEncoder:globalThis.TextEncoder,Uint8Array,btoa:globalThis.btoa,atob:globalThis.atob,Date,JSON,Promise,Map,Set,Array,Object,String,Number,Boolean,Error,initializeApp:()=>({}),getAuth:()=>auth,getFirestore:()=>({}),connectAuthEmulator:()=>{},connectFirestoreEmulator:()=>{},onAuthStateChanged:(_auth,callback)=>{callbacksAuth.push(callback);return()=>{}},createUserWithEmailAndPassword:async()=>({user:auth.currentUser}),signInWithEmailAndPassword:async()=>({user:auth.currentUser}),GoogleAuthProvider:class{},signInWithPopup:async()=>({user:auth.currentUser}),signOutFirebase:async()=>{auth.currentUser=null;callbacksAuth.forEach(callback=>callback(null))},doc:(...partes)=>partes,collection:(...partes)=>partes,getDoc:async(...args)=>getDocImpl?getDocImpl(...args):({exists:()=>false,data:()=>null}),getDocs:async(...args)=>{metricas.getDocs++;return getDocsImpl?getDocsImpl(...args):{docs:[]}},setDoc:async(...args)=>{metricas.setDoc++;metricas.setDocs.push(args);return setDocImpl?.(...args)},serverTimestamp:()=>({})};
  vm.createContext(contextoSync);vm.runInContext(fonteSyncTeste,contextoSync);const api=contextoSync.window.PortoSeguroSync;api.inicializar(storage);api.definirChaveSincronizacao({id:'chave-teste'});return{api,metricas,dadosLocais,auth,mudarUsuario:novoUid=>{auth.currentUser=novoUid?{uid:novoUid,email:`${novoUid}@example.com`}:null;callbacksAuth.forEach(callback=>callback(auth.currentUser))}};
}

function storageSyncVazio(sobrescritas={}){return{informacoes:()=>({modo:'indexeddb',desbloqueado:true}),buscarTodos:async()=>[],salvar:async()=>{},excluir:async()=>{},buscarFeedbackApoio:async()=>[],salvarFeedbackApoio:async()=>{},buscarRelatorios:async()=>[],salvarRelatorio:async()=>{},buscarPlanoSeguranca:async()=>null,salvarPlanoSeguranca:async()=>{},excluirPlanoSeguranca:async()=>{},buscarPerfilAcolhimento:async()=>null,salvarPerfilAcolhimento:async()=>{},excluirPerfilAcolhimento:async()=>{},buscarCaixaAcolhimento:async()=>null,salvarCaixaAcolhimento:async()=>{},cifrarObjeto:async(_chave,valor)=>({iv:'iv',dados:JSON.stringify(valor)}),decifrarObjeto:async(_chave,bruto)=>{if(typeof bruto.dados!=='string')return bruto.dados;try{return JSON.parse(bruto.dados)}catch{return bruto.dados}},...sobrescritas}}
function docSync(id,dados,remotoMs){return{id,data:()=>({id,cifrado:true,iv:'iv',dados,atualizadoServidor:{toMillis:()=>remotoMs}})}}
function docSyncSemTimestamp(id,dados){return{id,data:()=>({id,cifrado:true,iv:'iv',dados})}}

testeAsync('motor de sincronização não inicia no fallback localStorage',async()=>{let leituras=0;const storage={informacoes:()=>({modo:'localStorage',desbloqueado:true}),buscarTodos:async()=>{leituras++;return[]}},teste=criarSyncTeste({storage}),resultado=await teste.api.sincronizarAgora();assert.equal(resultado.motivo,'modo-compatibilidade');assert.equal(leituras,0);assert.equal(teste.metricas.getDocs,0);assert.equal(teste.metricas.setDoc,0)});

testeAsync('pausa durante leitura remota encerra sincronização antes de efeitos locais ou remotos',async()=>{let liberarDocs,sinalizarDocs,leiturasRegistros=0,leiturasFeedback=0;const docsIniciados=new Promise(resolve=>{sinalizarDocs=resolve}),docsPendentes=new Promise(resolve=>{liberarDocs=resolve}),storage={informacoes:()=>({modo:'indexeddb',desbloqueado:true}),buscarTodos:async()=>{leiturasRegistros++;return[]},salvar:async()=>{},excluir:async()=>{},buscarFeedbackApoio:async()=>{leiturasFeedback++;return[]},salvarFeedbackApoio:async()=>{},buscarRelatorios:async()=>[],salvarRelatorio:async()=>{},buscarPlanoSeguranca:async()=>null,salvarPlanoSeguranca:async()=>{},excluirPlanoSeguranca:async()=>{},buscarPerfilAcolhimento:async()=>null,salvarPerfilAcolhimento:async()=>{},excluirPerfilAcolhimento:async()=>{},buscarCaixaAcolhimento:async()=>null,salvarCaixaAcolhimento:async()=>{},cifrarObjeto:async()=>({iv:'iv',dados:'dados'}),decifrarObjeto:async()=>({})},teste=criarSyncTeste({storage,getDocsImpl:async()=>{sinalizarDocs();return docsPendentes}}),sincronizacao=teste.api.sincronizarAgora();await docsIniciados;teste.api.pausarSincronizacao('bloqueado');liberarDocs({docs:[]});const resultado=await sincronizacao;assert.equal(resultado.pausado,true);assert.equal(resultado.motivo,'bloqueado');assert.equal(leiturasRegistros,1);assert.equal(leiturasFeedback,0);assert.equal(teste.metricas.getDocs,1);assert.equal(teste.metricas.setDoc,0);assert.equal(teste.metricas.estadoSyncGravado,0)});

testeAsync('bookkeeping de outra conta não gera tombstone na conta atual',async()=>{let planoSalvo=null,exclusoes=0;const storage=storageSyncVazio({salvarPlanoSeguranca:async item=>{planoSalvo=item},excluirPlanoSeguranca:async()=>{exclusoes++}}),remoto={id:'plano-pessoal',updatedAt:'2026-08-09T12:00:00Z',sinais:'plano da conta atual'},marcaAntiga={planoSeguranca:{'plano-pessoal':{remotoMs:100,local:null,tombstone:'antigo'}}},teste=criarSyncTeste({storage,dadosIniciais:[['portoSeguro.syncEstado.v1',JSON.stringify(marcaAntiga)],['portoSeguro.syncEstado.v1.conta-anterior',JSON.stringify(marcaAntiga)]],getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSync('plano-pessoal',remoto,200)]}:{docs:[]}}),resultado=await teste.api.sincronizarAgora();assert.equal(resultado.ok,true);assert.equal(planoSalvo.sinais,'plano da conta atual');assert.equal(exclusoes,0);assert.equal(teste.metricas.setDoc,0);assert.equal(teste.dadosLocais.has('portoSeguro.syncEstado.v1.usuario-teste'),true)});

testeAsync('item recriado vence tombstone já conhecido pelo token excluidoEm',async()=>{const token='2026-08-08T12:00:00.000Z',recriado={id:'plano-pessoal',updatedAt:'2026-08-09T12:00:00Z',sinais:'plano recriado'};let exclusoes=0;const empacotados=[],storage=storageSyncVazio({buscarPlanoSeguranca:async()=>recriado,excluirPlanoSeguranca:async()=>{exclusoes++},cifrarObjeto:async(_chave,valor)=>{empacotados.push(valor);return{iv:'iv',dados:'dados'}}}),chave='portoSeguro.syncEstado.v1.usuario-teste',teste=criarSyncTeste({storage,dadosIniciais:[[chave,JSON.stringify({planoSeguranca:{'plano-pessoal':{remotoMs:100,local:null,tombstone:token}}})]],getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSync('plano-pessoal',{excluido:true,excluidoEm:token},200)]}:{docs:[]}}),resultado=await teste.api.sincronizarAgora(),marca=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'],documento=empacotados.at(-1);assert.equal(resultado.ok,true);assert.equal(exclusoes,0);assert.equal(teste.metricas.setDoc,1);assert.equal(empacotados.length,2);assert.equal(documento.sinais,'plano recriado');assert.equal(documento.excluido,undefined);assert.equal(marca.local,recriado.updatedAt);assert.equal(marca.tombstone,undefined)});

testeAsync('falha ao reenviar recriação sobre tombstone não apaga o item no retry',async()=>{const token='2026-08-08T12:00:00.000Z',recriado={id:'plano-pessoal',updatedAt:'2026-08-09T12:00:00Z',sinais:'recriado'};let plano=recriado,exclusoes=0,tentativas=0;const chave='portoSeguro.syncEstado.v1.usuario-teste',storage=storageSyncVazio({buscarPlanoSeguranca:async()=>plano,excluirPlanoSeguranca:async()=>{exclusoes++;plano=null}}),teste=criarSyncTeste({storage,dadosIniciais:[[chave,JSON.stringify({planoSeguranca:{'plano-pessoal':{remotoMs:100,local:null,tombstone:token}}})]],getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSync('plano-pessoal',{excluido:true,excluidoEm:token},200)]}:{docs:[]},setDocImpl:async()=>{tentativas++;if(tentativas===1)throw new Error('offline')}});assert.equal((await teste.api.sincronizarAgora()).ok,false);const pendente=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'].uploadPendente;assert.equal(pendente.tombstoneSuperado.token,token);assert.equal((await teste.api.sincronizarAgora()).ok,true);assert.equal(exclusoes,0);assert.equal(tentativas,2);assert.equal(plano.sinais,'recriado')});

testeAsync('documento remoto recriado após tombstone volta ao armazenamento local',async()=>{const token='2026-08-07T12:00:00.000Z',remoto={id:'plano-pessoal',updatedAt:'2026-08-09T15:00:00Z',sinais:'recriado em outro aparelho'};let salvo=null;const storage=storageSyncVazio({salvarPlanoSeguranca:async item=>{salvo=item}}),chave='portoSeguro.syncEstado.v1.usuario-teste',teste=criarSyncTeste({storage,dadosIniciais:[[chave,JSON.stringify({planoSeguranca:{'plano-pessoal':{remotoMs:100,local:null,tombstone:token}}})]],getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSync('plano-pessoal',remoto,300)]}:{docs:[]}}),resultado=await teste.api.sincronizarAgora(),marca=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'];assert.equal(resultado.ok,true);assert.equal(salvo.sinais,'recriado em outro aparelho');assert.equal(teste.metricas.setDoc,0);assert.equal(marca.local,remoto.updatedAt);assert.equal(marca.tombstone,undefined)});

testeAsync('versão moderna posterior atualiza documento legado sem timestamp',async()=>{const legado={id:'plano-pessoal',updatedAt:'2026-08-08T10:00:00Z',sinais:'legado'},moderno={id:'plano-pessoal',updatedAt:'2026-08-09T14:00:00Z',sinais:'atualização remota'};let local=null,fase=0;const storage=storageSyncVazio({buscarPlanoSeguranca:async()=>local,salvarPlanoSeguranca:async item=>{local=item}}),teste=criarSyncTeste({storage,getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[fase===0?docSyncSemTimestamp('plano-pessoal',legado):docSync('plano-pessoal',moderno,300)]}:{docs:[]}});assert.equal((await teste.api.sincronizarAgora()).ok,true);assert.equal(local.sinais,'legado');fase=1;assert.equal((await teste.api.sincronizarAgora()).ok,true);assert.equal(local.sinais,'atualização remota');assert.equal(teste.metricas.setDoc,0)});

testeAsync('tombstone novo vence recriação mesmo com timestamp menor',async()=>{const tokenAntigo='2026-08-07T12:00:00.000Z',tokenNovo='2026-08-08T12:00:00.000Z',recriado={id:'plano-pessoal',updatedAt:'2026-08-09T12:00:00Z',sinais:'recriado localmente'};let exclusoes=0;const storage=storageSyncVazio({buscarPlanoSeguranca:async()=>recriado,excluirPlanoSeguranca:async()=>{exclusoes++}}),chave='portoSeguro.syncEstado.v1.usuario-teste',teste=criarSyncTeste({storage,dadosIniciais:[[chave,JSON.stringify({planoSeguranca:{'plano-pessoal':{remotoMs:300,local:null,tombstone:tokenAntigo}}})]],getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSync('plano-pessoal',{excluido:true,excluidoEm:tokenNovo},200)]}:{docs:[]}}),resultado=await teste.api.sincronizarAgora(),marca=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'];assert.equal(resultado.ok,true);assert.equal(exclusoes,1);assert.equal(teste.metricas.setDoc,0);assert.equal(marca.tombstone,tokenNovo);assert.equal(marca.local,null)});

testeAsync('pausa após exclusão confirma tombstone antes de permitir recriação',async()=>{const token='2026-08-08T12:00:00.000Z',chave='portoSeguro.syncEstado.v1.usuario-teste';let plano={id:'plano-pessoal',updatedAt:'2026-08-08T10:00:00Z',sinais:'versão antiga'},exclusoes=0,liberarExclusao,sinalizarExclusao;const exclusaoIniciada=new Promise(resolve=>{sinalizarExclusao=resolve}),exclusaoPendente=new Promise(resolve=>{liberarExclusao=resolve}),storage=storageSyncVazio({buscarPlanoSeguranca:async()=>plano,excluirPlanoSeguranca:async()=>{exclusoes++;sinalizarExclusao();await exclusaoPendente;plano=null}}),teste=criarSyncTeste({storage,dadosIniciais:[[chave,JSON.stringify({planoSeguranca:{'plano-pessoal':{remotoMs:100,local:'2026-08-08T10:00:00Z'}}})]],getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSync('plano-pessoal',{excluido:true,excluidoEm:token},200)]}:{docs:[]}}),primeira=teste.api.sincronizarAgora();await exclusaoIniciada;teste.api.pausarSincronizacao('bloqueado');liberarExclusao();const pausada=await primeira,marcaAposPausa=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'];assert.equal(pausada.pausado,true);assert.equal(marcaAposPausa.tombstone,token);assert.equal(marcaAposPausa.local,null);plano={id:'plano-pessoal',updatedAt:'2026-08-09T12:00:00Z',sinais:'recriado depois da pausa'};const segunda=await teste.api.sincronizarAgora();assert.equal(segunda.ok,true);assert.equal(exclusoes,1);assert.equal(teste.metricas.setDoc,1);assert.equal(JSON.parse(teste.metricas.setDocs[0][1].dados).sinais,'recriado depois da pausa')});

testeAsync('vínculo local impede misturar dados entre contas',async()=>{let leituras=0;const storage=storageSyncVazio({buscarTodos:async()=>{leituras++;return[registroStorage('privado-conta-a','não enviar')]}}),teste=criarSyncTeste({storage,uid:'conta-b',dadosIniciais:[['portoSeguro.syncContaDados.v1','conta-a']]}),resultado=await teste.api.sincronizarAgora();assert.equal(resultado.pausado,true);assert.equal(resultado.motivo,'conta-local-diferente');assert.equal(leituras,0);assert.equal(teste.metricas.getDocs,0);assert.equal(teste.metricas.setDoc,0)});

testeAsync('vínculo durável permite sync mesmo se o espelho localStorage falhar',async()=>{let vinculos=0;const storage=storageSyncVazio({vincularContaSincronizacao:async uid=>{vinculos++;assert.equal(uid,'usuario-teste');return null}}),teste=criarSyncTeste({storage,aoSetItem:chave=>{if(chave==='portoSeguro.syncContaDados.v1')throw Object.assign(new Error('espelho indisponível'),{name:'QuotaExceededError'})}}),resultado=await teste.api.sincronizarAgora();assert.equal(resultado.ok,true);assert.equal(vinculos,1);assert.ok(teste.metricas.getDocs>0);assert.equal(teste.metricas.setDoc,0)});

testeAsync('falha ao ler bookkeeping durável retorna erro controlado',async()=>{const storage=storageSyncVazio({buscarEstadoSincronizacao:async()=>{throw new Error('IndexedDB indisponível')}}),teste=criarSyncTeste({storage}),resultado=await teste.api.sincronizarAgora();assert.equal(resultado.ok,false);assert.match(resultado.erro,/IndexedDB indisponível/);assert.equal(teste.metricas.getDocs,0)});

testeAsync('mudança externa de usuário invalida a chave de sincronização em memória',async()=>{const storage=storageSyncVazio(),teste=criarSyncTeste({storage,uid:'conta-a'});assert.equal(teste.api.temChaveSincronizacao(),true);teste.mudarUsuario('conta-b');assert.equal(teste.api.temChaveSincronizacao(),false);const resultado=await teste.api.sincronizarAgora();assert.equal(resultado.motivo,'configuracao-incompleta');assert.equal(teste.metricas.getDocs,0);assert.equal(teste.metricas.setDoc,0)});

testeAsync('sincronização em andamento mantém a trava até a leitura remota terminar',async()=>{let liberar,sinalizar;const iniciada=new Promise(resolve=>{sinalizar=resolve}),pendente=new Promise(resolve=>{liberar=resolve}),teste=criarSyncTeste({storage:storageSyncVazio(),getDocsImpl:async()=>{sinalizar();return pendente}}),primeira=teste.api.sincronizarAgora();await iniciada;assert.equal(teste.api.status().emAndamento,true);const segunda=await teste.api.sincronizarAgora();assert.equal(segunda.motivo,'em-andamento');liberar({docs:[]});assert.equal((await primeira).ok,true);assert.equal(teste.api.status().emAndamento,false)});

testeAsync('troca de conta durante a criação da chave não associa material à nova sessão',async()=>{let liberar,sinalizar;const iniciada=new Promise(resolve=>{sinalizar=resolve}),pendente=new Promise(resolve=>{liberar=resolve}),teste=criarSyncTeste({storage:storageSyncVazio(),uid:'conta-a',setDocImpl:async()=>{sinalizar();await pendente}}),criacao=teste.api.configurarChaveSincronizacaoPelaPrimeiraVez('frase segura').then(()=>null,erro=>erro);await iniciada;teste.mudarUsuario('conta-b');liberar();const erro=await criacao;assert.equal(erro.name,'SyncSessionChangedError');assert.equal(teste.api.temChaveSincronizacao(),false);assert.deepEqual(teste.metricas.setDocs[0][0].slice(1,3),['usuarios','conta-a'])});

testeAsync('edição local feita durante getDocs não é apagada por snapshot antigo',async()=>{const token='2026-08-09T10:00:00.000Z';let plano={id:'plano-pessoal',updatedAt:'2026-08-09T09:00:00Z',sinais:'antigo'},exclusoes=0,liberar,sinalizar;const iniciada=new Promise(resolve=>{sinalizar=resolve}),pendente=new Promise(resolve=>{liberar=resolve}),storage=storageSyncVazio({buscarPlanoSeguranca:async()=>plano,excluirPlanoSeguranca:async()=>{exclusoes++;plano=null}}),teste=criarSyncTeste({storage,getDocsImpl:async ref=>{if(ref.at(-1)!=='planoSeguranca')return{docs:[]};sinalizar();await pendente;return{docs:[docSync('plano-pessoal',{excluido:true,excluidoEm:token},200)]}}}),sincronizacao=teste.api.sincronizarAgora();await iniciada;plano={...plano,updatedAt:'2026-08-09T11:00:00Z',sinais:'edição nova'};liberar();const resultado=await sincronizacao;assert.equal(resultado.pausado,true);assert.equal(resultado.motivo,'dados-locais-alterados');assert.equal(exclusoes,0);assert.equal(plano.sinais,'edição nova')});

testeAsync('falha ao persistir marcador desfaz exclusão local',async()=>{const token='2026-08-09T10:00:00.000Z';let plano={id:'plano-pessoal',updatedAt:'2026-08-09T09:00:00Z',sinais:'preservar'},exclusoes=0;const storage=storageSyncVazio({buscarPlanoSeguranca:async()=>plano,salvarPlanoSeguranca:async item=>{plano=item},excluirPlanoSeguranca:async()=>{exclusoes++;plano=null}}),teste=criarSyncTeste({storage,aoSetItem:chave=>{if(chave.startsWith('portoSeguro.syncEstado.v1.'))throw Object.assign(new Error('sem espaço'),{name:'QuotaExceededError'})},getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSync('plano-pessoal',{excluido:true,excluidoEm:token},200)]}:{docs:[]}}),resultado=await teste.api.sincronizarAgora();assert.equal(resultado.ok,false);assert.equal(exclusoes,1);assert.equal(plano.sinais,'preservar');assert.equal(teste.dadosLocais.has('portoSeguro.syncEstado.v1.usuario-teste'),false)});

testeAsync('falha ao enviar tombstone preserva marcador para não apagar recriação',async()=>{const remoto={id:'plano-pessoal',updatedAt:'2026-08-09T08:00:00Z',sinais:'versão remota'},chave='portoSeguro.syncEstado.v1.usuario-teste';let plano=null,tentativas=0;const storage=storageSyncVazio({buscarPlanoSeguranca:async()=>plano,salvarPlanoSeguranca:async item=>{plano=item},excluirPlanoSeguranca:async()=>{plano=null}}),teste=criarSyncTeste({storage,dadosIniciais:[[chave,JSON.stringify({planoSeguranca:{'plano-pessoal':{remotoMs:100,local:'2026-08-09T07:00:00Z'}}})]],getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSync('plano-pessoal',remoto,200)]}:{docs:[]},setDocImpl:async()=>{tentativas++;if(tentativas===1)throw new Error('rede caiu após preparar o journal')}});const primeira=await teste.api.sincronizarAgora(),marca=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'];assert.equal(primeira.ok,false);assert.equal(marca.local,null);assert.equal(typeof marca.tombstonePendente,'string');assert.equal(marca.tombstone,undefined);plano={id:'plano-pessoal',updatedAt:'2026-08-09T12:00:00Z',sinais:'recriado localmente'};const segunda=await teste.api.sincronizarAgora();assert.equal(segunda.ok,true);assert.equal(tentativas,2);assert.equal(JSON.parse(teste.metricas.setDocs[1][1].dados).sinais,'recriado localmente');assert.equal(plano.sinais,'recriado localmente')});

testeAsync('tombstone pendente é repetido após falha sem ressuscitar remoto',async()=>{const remoto={id:'plano-pessoal',updatedAt:'2026-08-09T08:00:00Z',sinais:'deve continuar excluído'},chave='portoSeguro.syncEstado.v1.usuario-teste';let tentativas=0;const teste=criarSyncTeste({storage:storageSyncVazio(),dadosIniciais:[[chave,JSON.stringify({planoSeguranca:{'plano-pessoal':{remotoMs:100,local:'2026-08-09T07:00:00Z'}}})]],getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSync('plano-pessoal',remoto,200)]}:{docs:[]},setDocImpl:async()=>{tentativas++;if(tentativas===1)throw new Error('offline')}});assert.equal((await teste.api.sincronizarAgora()).ok,false);const pendente=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'].tombstonePendente;assert.equal(typeof pendente,'string');assert.equal((await teste.api.sincronizarAgora()).ok,true);const payload=JSON.parse(teste.metricas.setDocs[1][1].dados),marcaFinal=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'];assert.equal(payload.excluido,true);assert.equal(payload.excluidoEm,pendente);assert.equal(marcaFinal.tombstone,pendente);assert.equal(marcaFinal.tombstonePendente,undefined)});

testeAsync('documento sem timestamp não parece recriação durante retry de tombstone',async()=>{const remoto={id:'plano-pessoal',updatedAt:'2026-08-09T08:00:00Z',sinais:'deve ser excluído'},chave='portoSeguro.syncEstado.v1.usuario-teste',token='2026-08-09T09:00:00.000Z',tombstoneId='11111111-1111-4111-8111-111111111111';let salvos=0;const storage=storageSyncVazio({salvarPlanoSeguranca:async()=>{salvos++}}),teste=criarSyncTeste({storage,dadosIniciais:[[chave,JSON.stringify({planoSeguranca:{'plano-pessoal':{remotoMs:200,local:null,tombstonePendente:token,tombstoneIdPendente:tombstoneId}}})]],getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSyncSemTimestamp('plano-pessoal',remoto)]}:{docs:[]}}),resultado=await teste.api.sincronizarAgora(),payload=JSON.parse(teste.metricas.setDocs[0][1].dados);assert.equal(resultado.ok,true);assert.equal(salvos,0);assert.equal(teste.metricas.setDoc,1);assert.equal(payload.excluido,true);assert.equal(payload.excluidoEm,token);assert.equal(payload.tombstoneId,tombstoneId)});

testeAsync('tombstoneId novo vence recriação mesmo repetindo excluidoEm antigo',async()=>{const token='2026-08-08T12:00:00.000Z',idAntigo='11111111-1111-4111-8111-111111111111',idNovo='22222222-2222-4222-8222-222222222222',recriado={id:'plano-pessoal',updatedAt:'2026-08-09T12:00:00Z',sinais:'recriado localmente'};let plano=recriado,exclusoes=0;const storage=storageSyncVazio({buscarPlanoSeguranca:async()=>plano,excluirPlanoSeguranca:async()=>{exclusoes++;plano=null}}),chave='portoSeguro.syncEstado.v1.usuario-teste',teste=criarSyncTeste({storage,dadosIniciais:[[chave,JSON.stringify({planoSeguranca:{'plano-pessoal':{remotoMs:300,local:null,tombstone:token,tombstoneId:idAntigo}}})]],getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSync('plano-pessoal',{excluido:true,excluidoEm:token,tombstoneId:idNovo},200)]}:{docs:[]}}),resultado=await teste.api.sincronizarAgora(),marca=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'];assert.equal(resultado.ok,true);assert.equal(exclusoes,1);assert.equal(plano,null);assert.equal(teste.metricas.setDoc,0);assert.equal(marca.tombstoneId,idNovo)});

testeAsync('upload confirmado sem ack não sobrescreve edição local posterior com o mesmo carimbo',async()=>{const chave='portoSeguro.syncEstado.v1.usuario-teste';let plano={id:'plano-pessoal',updatedAt:'2026-08-09T10:00:00Z',sinais:'L1'},remoto={id:'plano-pessoal',updatedAt:'2026-08-09T08:00:00Z',sinais:'R0'},remotoMs=100,gravacoesEstado=0,salvosLocais=0;const storage=storageSyncVazio({buscarPlanoSeguranca:async()=>plano,salvarPlanoSeguranca:async item=>{salvosLocais++;plano=item}}),teste=criarSyncTeste({storage,dadosIniciais:[[chave,JSON.stringify({planoSeguranca:{'plano-pessoal':{remotoMs:100,local:'2026-08-09T07:00:00Z'}}})]],aoSetItem:chaveAtual=>{if(chaveAtual.startsWith('portoSeguro.syncEstado.v1.')&&++gravacoesEstado===2)throw new Error('ack IDB indisponível')},getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'?{docs:[docSync('plano-pessoal',remoto,remotoMs)]}:{docs:[]},setDocImpl:async(_ref,envelope)=>{remoto=JSON.parse(envelope.dados);remotoMs+=100}});assert.equal((await teste.api.sincronizarAgora()).ok,false);let marca=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'];assert.equal(marca.uploadPendente.assinatura,plano.updatedAt);plano={id:'plano-pessoal',updatedAt:'2026-08-09T10:00:00Z',sinais:'L2'};assert.equal((await teste.api.sincronizarAgora()).ok,true);marca=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'];assert.equal(teste.metricas.setDoc,2);assert.equal(remoto.sinais,'L2');assert.equal(plano.sinais,'L2');assert.equal(salvosLocais,0);assert.equal(marca.local,plano.updatedAt);assert.equal(marca.uploadPendente,undefined)});

testeAsync('upload mantém journal até observar o timestamp real do servidor',async()=>{const chave='portoSeguro.syncEstado.v1.usuario-teste',plano={id:'plano-pessoal',updatedAt:'2026-08-09T13:00:00Z',sinais:'publicar'};let remoto=null;const storage=storageSyncVazio({buscarPlanoSeguranca:async()=>plano}),teste=criarSyncTeste({storage,getDocsImpl:async ref=>ref.at(-1)==='planoSeguranca'&&remoto?{docs:[docSync('plano-pessoal',remoto,250)]}:{docs:[]},setDocImpl:async(_ref,envelope)=>{remoto=JSON.parse(envelope.dados)}});assert.equal((await teste.api.sincronizarAgora()).ok,true);let marca=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'];assert.equal(teste.metricas.setDoc,1);assert.equal(marca.remotoMs,null);assert.equal(marca.uploadConfirmado.assinatura,plano.updatedAt);assert.equal((await teste.api.sincronizarAgora()).ok,true);marca=JSON.parse(teste.dadosLocais.get(chave)).planoSeguranca['plano-pessoal'];assert.equal(teste.metricas.setDoc,1);assert.equal(marca.remotoMs,250);assert.equal(marca.uploadConfirmado,undefined);assert.equal(marca.local,plano.updatedAt)});

const fonteStorage=fs.readFileSync(require.resolve('../storage.js'),'utf8');
function criarStorageFallback(registros,dadosCompartilhados=null,{aoSetItem,aoRemoveItem,locks}={}){const dados=dadosCompartilhados||new Map();if(!dados.has('diario-v2'))dados.set('diario-v2',JSON.stringify({version:2,entries:registros}));const localStorage={getItem:chave=>dados.has(chave)?dados.get(chave):null,setItem:(chave,valor)=>{aoSetItem?.(chave,valor);dados.set(chave,String(valor))},removeItem:chave=>{aoRemoveItem?.(chave);return dados.delete(chave)}},window={};const contextoStorage={window,localStorage,navigator:locks?{locks}:undefined,console:{error:()=>{},info:()=>{}},crypto:globalThis.crypto,Blob:globalThis.Blob,TextEncoder:globalThis.TextEncoder,TextDecoder:globalThis.TextDecoder,btoa:globalThis.btoa,atob:globalThis.atob,Date,JSON,Promise,Map,Set,Array,Object,String,Number,Boolean,Error};vm.createContext(contextoStorage);vm.runInContext(fonteStorage,contextoStorage);return contextoStorage.window.PortoSeguroStorage}
async function prepararStorageFallback(registros,dadosCompartilhados=null,opcoes={}){const storage=criarStorageFallback(registros,dadosCompartilhados,opcoes);await storage.inicializar({chaveAtual:'diario-v2',chaveAntiga:'diario-v1',versaoBackup:2,normalizarRegistro:item=>item});return storage}
testeAsync('token de revisão indisponível nunca deixa chave pendente',async()=>{const storage=criarStorageFallback([]),chave=await globalThis.crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);await assert.rejects(storage.definirChave(chave,{indisponivel:true}));assert.equal(storage.temChave(),false);await storage.inicializar({chaveAtual:'diario-v2',chaveAntiga:'diario-v1',versaoBackup:2,normalizarRegistro:item=>item});await assert.rejects(storage.definirChave(chave,{indisponivel:true}),erro=>erro.name==='CryptoStateChangedError');assert.equal(storage.temChave(),false)});
testeAsync('mesclar backup mantém a versão local do mesmo ID',async()=>{const local={id:'mesmo',text:'local nova',createdAt:'2026-08-08T12:00:00Z'},antigo={id:'mesmo',text:'backup antigo',createdAt:'2026-08-01T12:00:00Z'},novo={id:'novo',text:'novo do backup',createdAt:'2026-08-02T12:00:00Z'},storage=await prepararStorageFallback([local]);await storage.importar([antigo,novo],false);const lista=await storage.buscarTodos();assert.equal(lista.find(x=>x.id==='mesmo').text,'local nova');assert.equal(lista.length,2)});
testeAsync('substituir backup continua sendo sobrescrita explícita',async()=>{const local={id:'mesmo',text:'local',createdAt:'2026-08-08T12:00:00Z'},backup={id:'mesmo',text:'backup',createdAt:'2026-08-01T12:00:00Z'},storage=await prepararStorageFallback([local]);await storage.importar([backup],true);assert.deepEqual((await storage.buscarTodos()).map(x=>x.text),['backup'])});

testeAsync('limpeza manual não remove fallback com alterações pendentes',async()=>{const dados=new Map(),storage=await prepararStorageFallback([registroStorage('antigo','base')],dados);await storage.salvar(registroStorage('novo','pendente'));await assert.rejects(storage.apagarCopiasCompatibilidade(),erro=>erro.name==='FallbackPendingChangesError');assert.equal(dados.has('diario-v2'),true);assert.equal(dados.has('portoSeguro.fallbackDirty.v1'),true);assert.deepEqual((await storage.buscarTodos()).map(item=>item.id).sort(),['antigo','novo'])});

testeAsync('Web Lock serializa storage de duas abas sem reentrada interna',async()=>{const filas=new Map(),metricas={ativas:0,maxAtivas:0},locks={request(nome,_opcoes,callback){const anterior=filas.get(nome)||Promise.resolve(),atual=anterior.catch(()=>{}).then(async()=>{metricas.ativas++;metricas.maxAtivas=Math.max(metricas.maxAtivas,metricas.ativas);try{return await callback()}finally{metricas.ativas--}});filas.set(nome,atual);return atual}},dados=new Map(),a=await prepararStorageFallback([],dados,{locks}),b=await prepararStorageFallback([],dados,{locks});await Promise.all([a.salvarRegistroComAudio(registroStorage('a','aba A'),{acao:'manter'}),b.salvar(registroStorage('b','aba B'))]);assert.equal(metricas.maxAtivas,1);assert.deepEqual((await a.buscarTodos()).map(item=>item.id).sort(),['a','b'])});

// Harness pequeno e deterministico para exercitar a API real de storage.js sem
// depender do IndexedDB do navegador. Cada transacao readwrite trabalha em uma
// copia e so publica os dados em oncomplete, preservando a atomicidade relevante
// para registro + audio nos testes abaixo.
function criarIndexedDBMemoria(){
  const bancos=new Map(),transacoes=[];
  let falhaProximaTransacao=null,falhaPutSincrona=null;
  const copiar=valor=>{
    if(valor===undefined)return undefined;
    try{return typeof structuredClone==='function'?structuredClone(valor):valor}catch{return valor}
  };
  const nomes=colecao=>({contains:nome=>colecao.has(nome)});

  function criarStore(meta,transacao=null){
    const dados=transacao?transacao.dados(meta.nome):meta.dados;
    const requisitar=operacao=>{
      if(!transacao){const req={};queueMicrotask(()=>{try{req.result=operacao();req.onsuccess?.({target:req})}catch(erro){req.error=erro;req.onerror?.({target:req})}});return req}
      return transacao.requisitar(operacao);
    };
    const chaveDe=(valor,chave)=>{
      const resultado=chave===undefined?valor?.[meta.keyPath]:chave;
      if(resultado===undefined){const erro=new Error('Chave ausente.');erro.name='DataError';throw erro}
      return resultado;
    };
    return{
      indexNames:nomes(meta.indices),
      createIndex:nome=>{meta.indices.add(nome);return{}},
      get:chave=>requisitar(()=>copiar(dados.get(chave))),
      getAll:()=>requisitar(()=>[...dados.values()].map(copiar)),
      getAllKeys:()=>requisitar(()=>[...dados.keys()]),
      put:(valor,chave)=>{if(transacao&&falhaPutSincrona?.store===meta.nome){const erro=falhaPutSincrona.erro;falhaPutSincrona=null;throw erro}return requisitar(()=>{const id=chaveDe(valor,chave);dados.set(id,copiar(valor));return id})},
      add:(valor,chave)=>requisitar(()=>{const id=chaveDe(valor,chave);if(dados.has(id)){const erro=new Error('Chave duplicada.');erro.name='ConstraintError';throw erro}dados.set(id,copiar(valor));return id}),
      delete:chave=>requisitar(()=>{dados.delete(chave)}),
      clear:()=>requisitar(()=>{dados.clear()})
    };
  }

  function criarTransacao(estado,nomesStores,modo){
    const lista=Array.isArray(nomesStores)?nomesStores:[nomesStores];
    transacoes.push({stores:[...lista],modo});
    const copias=new Map(lista.map(nome=>{
      const meta=estado.stores.get(nome);
      if(!meta)throw new Error(`Store ausente: ${nome}`);
      return[nome,new Map([...meta.dados].map(([chave,valor])=>[chave,copiar(valor)]))]
    }));
    let pendentes=0,finalizada=false,temporizador=null;
    const tx={
      error:null,
      dados:nome=>copias.get(nome),
      objectStore:nome=>{
        if(!copias.has(nome))throw new Error(`Store fora da transacao: ${nome}`);
        return criarStore(estado.stores.get(nome),tx)
      },
      abort(){
        if(finalizada)return;
        finalizada=true;
        if(temporizador)clearTimeout(temporizador);
        queueMicrotask(()=>tx.onabort?.({target:tx}));
      },
      requisitar(operacao){
        const req={};pendentes++;
        queueMicrotask(()=>{
          if(finalizada)return;
          try{req.result=operacao();req.onsuccess?.({target:req})}
          catch(erro){req.error=erro;tx.error=erro;req.onerror?.({target:req});tx.onerror?.({target:tx});tx.abort();return}
          finally{pendentes--;agendarConclusao()}
        });
        return req
      }
    };
    function agendarConclusao(){
      if(finalizada||pendentes)return;
      if(temporizador)clearTimeout(temporizador);
      temporizador=setTimeout(()=>{
        if(finalizada||pendentes)return;
        if(modo==='readwrite'&&falhaProximaTransacao){
          const erro=falhaProximaTransacao;falhaProximaTransacao=null;finalizada=true;tx.error=erro;
          tx.onabort?.({target:tx});
          return;
        }
        finalizada=true;
        if(modo==='readwrite')for(const[nome,dados]of copias)estado.stores.get(nome).dados=dados;
        tx.oncomplete?.({target:tx});
      },0);
    }
    agendarConclusao();
    return tx
  }

  function criarConexao(estado){
    return{
      objectStoreNames:nomes(estado.stores),
      createObjectStore(nome,{keyPath}){
        const meta={nome,keyPath,indices:new Set(),dados:new Map()};
        estado.stores.set(nome,meta);
        return criarStore(meta)
      },
      transaction:(_nomes,modo='readonly')=>criarTransacao(estado,_nomes,modo),
      close(){}
    };
  }

  const indexedDB={
    open(nome,versao){
      const req={};
      queueMicrotask(()=>{
        try{
          let estado=bancos.get(nome);
          if(!estado){estado={version:0,stores:new Map()};bancos.set(nome,estado)}
          const db=criarConexao(estado),anterior=estado.version;
          req.result=db;
          if(versao>anterior){
            req.transaction={objectStore:nomeStore=>criarStore(estado.stores.get(nomeStore))};
            req.onupgradeneeded?.({oldVersion:anterior,newVersion:versao,target:req});
            estado.version=versao;
          }
          req.onsuccess?.({target:req});
        }catch(erro){req.error=erro;req.onerror?.({target:req})}
      });
      return req
    }
  };
  return{
    indexedDB,
    transacoes,
    falharProximaTransacao(erro){falhaProximaTransacao=erro},
    falharProximoPutSincrono(store,erro){falhaPutSincrona={store,erro}},
    obter(nomeStore,chave){const estado=bancos.get('portoSeguroDB'),meta=estado?.stores.get(nomeStore);return copiar(meta?.dados.get(chave))},
    definir(nomeStore,chave,valor){const estado=bancos.get('portoSeguroDB'),meta=estado?.stores.get(nomeStore);meta.dados.set(chave,copiar(valor))},
    listar(nomeStore){const estado=bancos.get('portoSeguroDB'),meta=estado?.stores.get(nomeStore);return meta?[...meta.dados.values()].map(copiar):[]}
  }
}

async function prepararStorageIndexedDB({cryptoImpl=globalThis.crypto,memoria=null,dadosLocais=null,modoEsperado='indexeddb',aoSetItem,aoRemoveItem,locks,chaveAntesInicializacao=null}={}){
  memoria=memoria||criarIndexedDBMemoria();dadosLocais=dadosLocais||new Map();
  const localStorage={getItem:chave=>dadosLocais.has(chave)?dadosLocais.get(chave):null,setItem:(chave,valor)=>{aoSetItem?.(chave,valor);return dadosLocais.set(chave,String(valor))},removeItem:chave=>{aoRemoveItem?.(chave);return dadosLocais.delete(chave)}};
  const window={indexedDB:memoria.indexedDB};
  const contextoStorage={window,indexedDB:memoria.indexedDB,localStorage,navigator:locks?{locks}:undefined,console:{error:()=>{},info:()=>{}},crypto:cryptoImpl,Blob:globalThis.Blob,TextEncoder:globalThis.TextEncoder,TextDecoder:globalThis.TextDecoder,btoa:globalThis.btoa,atob:globalThis.atob,Date,JSON,Promise,Map,Set,Array,Object,String,Number,Boolean,Error,Uint8Array};
  vm.createContext(contextoStorage);
  vm.runInContext(fonteStorage,contextoStorage);
  const storage=contextoStorage.window.PortoSeguroStorage;
  if(chaveAntesInicializacao)await storage.definirChave(chaveAntesInicializacao);
  const inicializacao=await storage.inicializar({chaveAtual:'diario-v2',chaveAntiga:'diario-v1',versaoBackup:2,normalizarRegistro:item=>item});
  assert.equal(inicializacao.modo,modoEsperado);
  return{storage,memoria,dadosLocais,inicializacao}
}

function registroStorage(id,texto){return{id,text:texto,createdAt:'2026-08-08T12:00:00Z'}}
function blobAudio(texto){return new Blob([texto],{type:'audio/webm'})}
function criarLocksCompartilhados(){const filas=new Map();return{request(nome,_opcoes,callback){const anterior=filas.get(nome)||Promise.resolve(),atual=anterior.catch(()=>{}).then(callback);filas.set(nome,atual);return atual}}}

testeAsync('mutação local do sync confere a versão e confirma bookkeeping no mesmo commit',async()=>{const{storage}=await prepararStorageIndexedDB();const plano={id:'plano-pessoal',updatedAt:'2026-08-09T10:00:00Z',sinais:'não apagar por snapshot antigo'},estadoSync={planoSeguranca:{'plano-pessoal':{remotoMs:200,local:null,tombstone:'token'}}};await storage.salvarPlanoSeguranca(plano);const obsoleta=await storage.aplicarMutacaoSincronizacao({uid:'conta',colecao:'planoSeguranca',id:'plano-pessoal',assinaturaEsperada:'2026-08-09T09:00:00Z',acao:'excluir',estadoSync});assert.equal(obsoleta.aplicada,false);assert.equal((await storage.buscarPlanoSeguranca()).sinais,plano.sinais);assert.equal(await storage.buscarEstadoSincronizacao('conta'),null);const atual=await storage.aplicarMutacaoSincronizacao({uid:'conta',colecao:'planoSeguranca',id:'plano-pessoal',assinaturaEsperada:plano.updatedAt,acao:'excluir',estadoSync});assert.equal(atual.aplicada,true);assert.equal(await storage.buscarPlanoSeguranca(),null);assert.deepEqual(await storage.buscarEstadoSincronizacao('conta'),estadoSync)});

testeAsync('mutação atômica revalida outra aba mesmo sem Web Locks',async()=>{let atrasar=false,liberar,sinalizar;const cifragemIniciada=new Promise(resolve=>{sinalizar=resolve}),cifragemPendente=new Promise(resolve=>{liberar=resolve}),criptoA={getRandomValues:array=>globalThis.crypto.getRandomValues(array),randomUUID:()=>globalThis.crypto.randomUUID(),subtle:{encrypt:async(...args)=>{if(atrasar){sinalizar();await cifragemPendente}return globalThis.crypto.subtle.encrypt(...args)},decrypt:(...args)=>globalThis.crypto.subtle.decrypt(...args),importKey:(...args)=>globalThis.crypto.subtle.importKey(...args),deriveKey:(...args)=>globalThis.crypto.subtle.deriveKey(...args),deriveBits:(...args)=>globalThis.crypto.subtle.deriveBits(...args),digest:(...args)=>globalThis.crypto.subtle.digest(...args)}},memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),abaA=await prepararStorageIndexedDB({cryptoImpl:criptoA,memoria,dadosLocais}),abaB=await prepararStorageIndexedDB({memoria,dadosLocais}),chave=await globalThis.crypto.subtle.importKey('raw',globalThis.crypto.getRandomValues(new Uint8Array(32)),{name:'AES-GCM'},false,['encrypt','decrypt']);await abaA.storage.definirChave(chave);await abaB.storage.definirChave(chave);const inicial={id:'plano-pessoal',updatedAt:'2026-08-09T10:00:00Z',sinais:'versão lida pela aba A'};await abaB.storage.salvarPlanoSeguranca(inicial);atrasar=true;const aplicacao=abaA.storage.aplicarMutacaoSincronizacao({uid:'conta',colecao:'planoSeguranca',id:'plano-pessoal',assinaturaEsperada:inicial.updatedAt,acao:'salvar',item:{id:'plano-pessoal',updatedAt:'2026-08-09T09:00:00Z',sinais:'remoto antigo'},estadoSync:{planoSeguranca:{}}});await cifragemIniciada;const maisNovo={...inicial,updatedAt:'2026-08-09T11:00:00Z',sinais:'edição concorrente da aba B'};await abaB.storage.salvarPlanoSeguranca(maisNovo);liberar();const resultado=await aplicacao;assert.equal(resultado.aplicada,false);assert.equal(resultado.motivo,'dados-locais-alterados');assert.equal((await abaA.storage.buscarPlanoSeguranca()).sinais,maisNovo.sinais);assert.equal(await abaA.storage.buscarEstadoSincronizacao('conta'),null)});

testeAsync('remoção do PIN em outra aba invalida a chave antes da próxima gravação',async()=>{const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),locks=criarLocksCompartilhados(),abaA=await prepararStorageIndexedDB({memoria,dadosLocais,locks}),abaB=await prepararStorageIndexedDB({memoria,dadosLocais,locks}),chave=await globalThis.crypto.subtle.importKey('raw',globalThis.crypto.getRandomValues(new Uint8Array(32)),{name:'AES-GCM'},false,['encrypt','decrypt']);await abaA.storage.definirChave(chave);await abaA.storage.migrarCriptografia(chave);await abaB.storage.definirChave(chave);await abaB.storage.ativarCriptografiaInicial();await abaA.storage.migrarCriptografia(null);await abaB.storage.inicializar({chaveAtual:'diario-v2',chaveAntiga:'diario-v1',versaoBackup:2,normalizarRegistro:item=>item});await abaB.storage.salvar(registroStorage('apos-remocao-outra-aba','texto simples seguro'));const bruto=memoria.obter('registros','apos-remocao-outra-aba');assert.notEqual(bruto.cifrado,true);assert.equal(abaB.storage.temChave(),false);assert.equal(abaB.storage.informacoes().cifrado,false);const reaberta=await prepararStorageIndexedDB({memoria,dadosLocais,locks});assert.equal((await reaberta.storage.buscarPorId('apos-remocao-outra-aba')).text,'texto simples seguro')});

testeAsync('ativação ou troca do PIN em outra aba bloqueia chave obsoleta',async()=>{const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),locks=criarLocksCompartilhados(),abaA=await prepararStorageIndexedDB({memoria,dadosLocais,locks}),abaB=await prepararStorageIndexedDB({memoria,dadosLocais,locks}),chaveA=await globalThis.crypto.subtle.importKey('raw',globalThis.crypto.getRandomValues(new Uint8Array(32)),{name:'AES-GCM'},false,['encrypt','decrypt']),chaveB=await globalThis.crypto.subtle.importKey('raw',globalThis.crypto.getRandomValues(new Uint8Array(32)),{name:'AES-GCM'},false,['encrypt','decrypt']);await abaA.storage.definirChave(chaveA);await abaA.storage.migrarCriptografia(chaveA);await assert.rejects(abaB.storage.salvar(registroStorage('nao-plaintext','não gravar')),erro=>erro.name==='CryptoKeyRequiredError');assert.equal(memoria.obter('registros','nao-plaintext'),undefined);await abaB.storage.definirChave(chaveA);await abaB.storage.ativarCriptografiaInicial();await abaA.storage.migrarCriptografia(null);await abaA.storage.definirChave(chaveB);await abaA.storage.migrarCriptografia(chaveB);await assert.rejects(abaB.storage.salvar(registroStorage('nao-chave-antiga','não gravar')),erro=>erro.name==='CryptoKeyRequiredError');assert.equal(abaB.storage.temChave(),false);assert.equal(memoria.obter('registros','nao-chave-antiga'),undefined)});

testeAsync('chave definida antes da primeira inicialização ativa a cifragem pendente',async()=>{const chave=await globalThis.crypto.subtle.importKey('raw',globalThis.crypto.getRandomValues(new Uint8Array(32)),{name:'AES-GCM'},false,['encrypt','decrypt']),preparada=await prepararStorageIndexedDB({chaveAntesInicializacao:chave});assert.equal(preparada.storage.informacoes().cifrado,true);await preparada.storage.salvar(registroStorage('primeira-ativacao','cifrado'));assert.equal(preparada.memoria.obter('registros','primeira-ativacao').cifrado,true)});

testeAsync('desbloqueio enfileirado não recifra após outra aba remover o PIN',async()=>{let atrasar=false,liberar,sinalizar;const decifragemIniciada=new Promise(resolve=>{sinalizar=resolve}),decifragemPendente=new Promise(resolve=>{liberar=resolve}),criptoA={getRandomValues:array=>globalThis.crypto.getRandomValues(array),randomUUID:()=>globalThis.crypto.randomUUID(),subtle:{encrypt:(...args)=>globalThis.crypto.subtle.encrypt(...args),decrypt:async(...args)=>{if(atrasar){atrasar=false;sinalizar();await decifragemPendente}return globalThis.crypto.subtle.decrypt(...args)},importKey:(...args)=>globalThis.crypto.subtle.importKey(...args),deriveKey:(...args)=>globalThis.crypto.subtle.deriveKey(...args),deriveBits:(...args)=>globalThis.crypto.subtle.deriveBits(...args),digest:(...args)=>globalThis.crypto.subtle.digest(...args)}},memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),locks=criarLocksCompartilhados(),abaA=await prepararStorageIndexedDB({cryptoImpl:criptoA,memoria,dadosLocais,locks}),abaB=await prepararStorageIndexedDB({memoria,dadosLocais,locks}),chave=await globalThis.crypto.subtle.importKey('raw',globalThis.crypto.getRandomValues(new Uint8Array(32)),{name:'AES-GCM'},false,['encrypt','decrypt']);await abaA.storage.definirChave(chave);await abaA.storage.migrarCriptografia(chave);await abaA.storage.salvar(registroStorage('existente','preservar'));await abaB.storage.definirChave(chave);await abaB.storage.ativarCriptografiaInicial();atrasar=true;const remocao=abaA.storage.migrarCriptografia(null);await decifragemIniciada;const desbloqueioTardio=abaB.storage.ativarCriptografiaInicial().catch(erro=>erro);liberar();await remocao;await desbloqueioTardio;const meta=memoria.obter('metadados','criptografiaV1'),bruto=memoria.obter('registros','existente');assert.equal(meta.ativada,false);assert.notEqual(bruto.cifrado,true);assert.equal(abaB.storage.temChave(),false)});

testeAsync('owner do dataset permanece no IndexedDB mesmo sem espelho localStorage',async()=>{const memoria=criarIndexedDBMemoria(),primeira=await prepararStorageIndexedDB({memoria,dadosLocais:new Map()});assert.equal(await primeira.storage.vincularContaSincronizacao('conta-a'),null);const segunda=await prepararStorageIndexedDB({memoria,dadosLocais:new Map()});assert.equal(await segunda.storage.vincularContaSincronizacao('conta-b'),'conta-local-diferente');assert.equal(await segunda.storage.vincularContaSincronizacao('conta-a'),null)});

testeAsync('bookkeeping durável legado impede outra conta de reivindicar o dataset',async()=>{const{storage}=await prepararStorageIndexedDB();await storage.salvarEstadoSincronizacao('conta-a',{registros:{}});assert.equal(await storage.vincularContaSincronizacao('conta-b'),'conta-local-diferente');assert.equal(await storage.vincularContaSincronizacao('conta-a'),null)});

testeAsync('fallback sujo reconcilia versões novas e exclusões explícitas sem apagar IDs apenas ausentes',async()=>{
  const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),dirty='portoSeguro.fallbackDirty.v1';
  const base=[
    {id:'editado-fallback',text:'base',createdAt:'2026-08-01T12:00:00Z'},
    {id:'mais-novo-idb',text:'base',createdAt:'2026-08-01T12:00:00Z'},
    {id:'excluido-fallback',text:'será excluído explicitamente',createdAt:'2026-08-01T12:00:00Z'}
  ];
  dadosLocais.set('diario-v2',JSON.stringify({version:2,entries:base}));
  const primeira=await prepararStorageIndexedDB({memoria,dadosLocais});
  await primeira.storage.salvar({id:'mais-novo-idb',text:'versao IDB',createdAt:'2026-08-01T12:00:00Z',updatedAt:'2026-08-05T12:00:00Z'});
  await primeira.storage.salvar({id:'somente-idb',text:'nao pode sumir',createdAt:'2026-08-02T12:00:00Z'});

  const fallback=await prepararStorageFallback(base,dadosLocais);
  await fallback.salvar({id:'editado-fallback',text:'versao fallback',createdAt:'2026-08-01T12:00:00Z',updatedAt:'2026-08-04T12:00:00Z'});
  await fallback.salvar({id:'mais-novo-idb',text:'fallback antigo',createdAt:'2026-08-01T12:00:00Z',updatedAt:'2026-08-03T12:00:00Z'});
  await fallback.excluir('excluido-fallback');
  await fallback.salvar({id:'somente-fallback',text:'novo no fallback',createdAt:'2026-08-06T12:00:00Z'});
  assert.equal(dadosLocais.has(dirty),true);

  const quota=new Error('quota simulada');quota.name='QuotaExceededError';memoria.falharProximaTransacao(quota);
  await prepararStorageIndexedDB({memoria,dadosLocais,modoEsperado:'localStorage'});
  assert.equal(dadosLocais.has(dirty),true);
  assert.equal(memoria.obter('registros','editado-fallback').text,'base');
  assert.equal(memoria.obter('registros','somente-fallback'),undefined);

  const retorno=await prepararStorageIndexedDB({memoria,dadosLocais});
  const porId=new Map((await retorno.storage.buscarTodos()).map(item=>[item.id,item]));
  assert.equal(retorno.inicializacao.migracao.reconciliada,true);
  assert.equal(retorno.inicializacao.migracao.quantidade,2);
  assert.equal(retorno.inicializacao.migracao.excluidos,1);
  assert.equal(porId.get('editado-fallback').text,'versao fallback');
  assert.equal(porId.get('somente-fallback').text,'novo no fallback');
  assert.equal(porId.get('mais-novo-idb').text,'versao IDB');
  assert.equal(porId.has('excluido-fallback'),false);
  assert.equal(porId.get('somente-idb').text,'nao pode sumir');
  assert.equal(JSON.parse(dadosLocais.get(dirty)).reconciliado,true);
  const ultimaEscrita=[...memoria.transacoes].reverse().find(item=>item.modo==='readwrite');
  assert.deepEqual([...ultimaEscrita.stores].sort(),['audiosDiario','metadados','registros']);
});

testeAsync('cópia fallback de versão antiga também é reconciliada pela data quando não possui marcador dirty',async()=>{
  const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),dirty='portoSeguro.fallbackDirty.v1';
  dadosLocais.set('diario-v2',JSON.stringify({version:2,updatedAt:'2026-08-01T00:00:00Z',entries:[registroStorage('base-legada','base')]}));
  await prepararStorageIndexedDB({memoria,dadosLocais});
  const fallback=await prepararStorageFallback([registroStorage('base-legada','base')],dadosLocais);
  await fallback.salvar({id:'novo-legado',text:'edição feita no fallback antigo',createdAt:'2026-08-09T12:00:00Z'});
  const copia=JSON.parse(dadosLocais.get('diario-v2'));copia.updatedAt='2030-01-01T00:00:00Z';dadosLocais.set('diario-v2',JSON.stringify(copia));dadosLocais.delete(dirty);
  const retorno=await prepararStorageIndexedDB({memoria,dadosLocais});
  assert.equal(retorno.inicializacao.migracao.reconciliada,true);
  assert.equal((await retorno.storage.buscarPorId('novo-legado')).text,'edição feita no fallback antigo');
});

testeAsync('substituição escolhida no fallback substitui exatamente o IndexedDB e limpa seus áudios',async()=>{
  const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),base={id:'mesmo-replace',text:'cópia local antiga',createdAt:'2026-08-01T12:00:00Z'};
  dadosLocais.set('diario-v2',JSON.stringify({version:2,entries:[base]}));
  const primeira=await prepararStorageIndexedDB({memoria,dadosLocais});
  await primeira.storage.salvarRegistroComAudio({id:'mesmo-replace',text:'versão IDB mais nova',createdAt:base.createdAt,updatedAt:'2026-08-10T12:00:00Z'},{acao:'substituir',blob:blobAudio('audio-antigo')});
  await primeira.storage.salvarRegistroComAudio(registroStorage('somente-idb-replace','não deve reaparecer'),{acao:'substituir',blob:blobAudio('outro-audio')});
  const fallback=await prepararStorageFallback([base],dadosLocais),backup={id:'mesmo-replace',text:'backup escolhido explicitamente',createdAt:'2026-07-01T12:00:00Z'};
  await fallback.importar([backup],true);
  const retorno=await prepararStorageIndexedDB({memoria,dadosLocais}),lista=await retorno.storage.buscarTodos();
  assert.equal(retorno.inicializacao.migracao.substituida,true);assert.deepEqual(lista.map(item=>item.id),['mesmo-replace']);assert.equal(lista[0].text,'backup escolhido explicitamente');assert.equal(await retorno.storage.buscarAudioDiario('mesmo-replace'),undefined);assert.equal(await retorno.storage.buscarAudioDiario('somente-idb-replace'),undefined);
});

testeAsync('falha ao gravar substituição no fallback não deixa marcador destrutivo',async()=>{
  const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),dirty='portoSeguro.fallbackDirty.v1',base=registroStorage('base-fallback-falho','cópia antiga');
  dadosLocais.set('diario-v2',JSON.stringify({version:2,entries:[base]}));
  const primeira=await prepararStorageIndexedDB({memoria,dadosLocais});
  await primeira.storage.salvarRegistroComAudio(registroStorage('somente-idb-seguro','não pode ser apagado'),{acao:'substituir',blob:blobAudio('audio-seguro')});
  const quota=new Error('quota simulada');quota.name='QuotaExceededError';let falhar=true;
  const fallback=await prepararStorageFallback([base],dadosLocais,{aoSetItem:chave=>{if(falhar&&chave==='diario-v2'){falhar=false;throw quota}}});
  await assert.rejects(fallback.importar([registroStorage('backup-nao-confirmado','não foi gravado')],true),erro=>erro.name==='QuotaExceededError');
  assert.equal(dadosLocais.has(dirty),true);
  assert.notEqual(JSON.parse(dadosLocais.get(dirty)).snapshotId,JSON.parse(dadosLocais.get('diario-v2')).fallbackSnapshotId||null);
  await fallback.salvar(registroStorage('gravacao-posterior-valida','deve ser mesclada sem herdar a substituição falha'));
  const retorno=await prepararStorageIndexedDB({memoria,dadosLocais});
  assert.equal(retorno.inicializacao.migracao.substituida,false);
  assert.equal((await retorno.storage.buscarPorId('somente-idb-seguro')).text,'não pode ser apagado');
  assert.equal(await (await retorno.storage.buscarAudioDiario('somente-idb-seguro')).blob.text(),'audio-seguro');
  assert.equal((await retorno.storage.buscarPorId('gravacao-posterior-valida')).text,'deve ser mesclada sem herdar a substituição falha');
});

testeAsync('gravação fallback interrompida preserva a última substituição confirmada',async()=>{
  const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),base=registroStorage('base-confirmada','base antiga');
  dadosLocais.set('diario-v2',JSON.stringify({version:2,entries:[base]}));
  const primeira=await prepararStorageIndexedDB({memoria,dadosLocais});
  await primeira.storage.salvarRegistroComAudio(registroStorage('somente-idb-removivel','será removido pela substituição confirmada'),{acao:'substituir',blob:blobAudio('audio-removivel')});
  let falharProximaCopia=false;
  const fallback=await prepararStorageFallback([base],dadosLocais,{aoSetItem:chave=>{if(falharProximaCopia&&chave==='diario-v2'){falharProximaCopia=false;const erro=new Error('quota simulada');erro.name='QuotaExceededError';throw erro}}});
  const backup=registroStorage('backup-confirmado','substituição válida');
  await fallback.importar([backup],true);
  const snapshotConfirmado=JSON.parse(dadosLocais.get('diario-v2')).fallbackSnapshotId;
  falharProximaCopia=true;
  await assert.rejects(fallback.excluir('backup-confirmado'),erro=>erro.name==='QuotaExceededError');
  const marcadorPendente=JSON.parse(dadosLocais.get('portoSeguro.fallbackDirty.v1'));
  assert.equal(marcadorPendente.baseConfirmada.snapshotId,snapshotConfirmado);
  assert.equal(marcadorPendente.baseConfirmada.substituirTudo,true);
  const retorno=await prepararStorageIndexedDB({memoria,dadosLocais});
  assert.equal(retorno.inicializacao.migracao.substituida,true);
  assert.deepEqual((await retorno.storage.buscarTodos()).map(item=>item.id),['backup-confirmado']);
  assert.equal(await retorno.storage.buscarAudioDiario('somente-idb-removivel'),undefined);
});

testeAsync('snapshot fallback já reconciliado não reaplica substituição nem a propaga',async()=>{
  const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),base=registroStorage('base-ack','base');
  dadosLocais.set('diario-v2',JSON.stringify({version:2,entries:[base]}));
  await prepararStorageIndexedDB({memoria,dadosLocais});
  const fallback=await prepararStorageFallback([base],dadosLocais);
  await fallback.importar([registroStorage('backup-ack','backup')],true);
  const primeiraRecuperacao=await prepararStorageIndexedDB({memoria,dadosLocais});
  assert.equal(primeiraRecuperacao.inicializacao.migracao.substituida,true);
  assert.equal(JSON.parse(dadosLocais.get('portoSeguro.fallbackDirty.v1')).reconciliado,true);
  await primeiraRecuperacao.storage.salvarRegistroComAudio(registroStorage('posterior-idb','deve sobreviver'),{acao:'substituir',blob:blobAudio('audio-posterior')});
  const segundaRecuperacao=await prepararStorageIndexedDB({memoria,dadosLocais});
  assert.equal(segundaRecuperacao.inicializacao.migracao.executada,false);
  assert.equal((await segundaRecuperacao.storage.buscarPorId('posterior-idb')).text,'deve sobreviver');
  const fallbackPosterior=await prepararStorageFallback(await segundaRecuperacao.storage.buscarTodos(),dadosLocais);
  await fallbackPosterior.salvar(registroStorage('novo-fallback-ack','mesclagem posterior'));
  const terceiraRecuperacao=await prepararStorageIndexedDB({memoria,dadosLocais});
  assert.equal(terceiraRecuperacao.inicializacao.migracao.substituida,false);
  assert.equal((await terceiraRecuperacao.storage.buscarPorId('posterior-idb')).text,'deve sobreviver');
  assert.equal(await (await terceiraRecuperacao.storage.buscarAudioDiario('posterior-idb')).blob.text(),'audio-posterior');
  assert.equal((await terceiraRecuperacao.storage.buscarPorId('novo-fallback-ack')).text,'mesclagem posterior');
});

testeAsync('falha ao gravar ack não propaga substituição já reconciliada',async()=>{
  const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),dirty='portoSeguro.fallbackDirty.v1',base=registroStorage('base-ack-falho','base');
  dadosLocais.set('diario-v2',JSON.stringify({version:2,entries:[base]}));
  await prepararStorageIndexedDB({memoria,dadosLocais});
  const fallback=await prepararStorageFallback([base],dadosLocais),backup=registroStorage('backup-ack-falho','backup confirmado');
  await fallback.importar([backup],true);
  let falharAck=true;const quota=new Error('ack sem espaço');quota.name='QuotaExceededError';
  const primeiraRecuperacao=await prepararStorageIndexedDB({memoria,dadosLocais,aoSetItem:(chave,valor)=>{if(falharAck&&chave===dirty&&JSON.parse(valor).reconciliado===true){falharAck=false;throw quota}}});
  assert.equal(primeiraRecuperacao.inicializacao.migracao.substituida,true);
  assert.equal(JSON.parse(dadosLocais.get(dirty)).aplicacaoIniciada,true);
  await primeiraRecuperacao.storage.salvarRegistroComAudio(registroStorage('posterior-ack-falho','deve sobreviver'),{acao:'substituir',blob:blobAudio('audio-posterior-ack')});
  const fallbackPosterior=await prepararStorageFallback([backup],dadosLocais);
  await fallbackPosterior.salvar(registroStorage('novo-fallback-apos-ack-falho','delta novo'));
  const marcadorNovo=JSON.parse(dadosLocais.get(dirty));
  assert.equal(marcadorNovo.substituirTudo,false);assert.deepEqual(marcadorNovo.idsAlterados,['novo-fallback-apos-ack-falho']);assert.equal(marcadorNovo.baseEmAplicacao.aplicacaoIniciada,true);
  let falharC=true;const quotaC=new Error('cópia C interrompida');quotaC.name='QuotaExceededError';
  const fallbackC=await prepararStorageFallback([backup],dadosLocais,{aoSetItem:chave=>{if(falharC&&chave==='diario-v2'){falharC=false;throw quotaC}}});
  await assert.rejects(fallbackC.salvar(registroStorage('nao-confirmado-apos-ack-falho','não deve entrar')),erro=>erro.name==='QuotaExceededError');
  const marcadorC=JSON.parse(dadosLocais.get(dirty));assert.equal(marcadorC.baseConfirmada.snapshotId,JSON.parse(dadosLocais.get('diario-v2')).fallbackSnapshotId);assert.equal(marcadorC.baseEmAplicacao.aplicacaoIniciada,true);
  const final=await prepararStorageIndexedDB({memoria,dadosLocais}),ids=(await final.storage.buscarTodos()).map(item=>item.id).sort();
  assert.deepEqual(ids,['backup-ack-falho','novo-fallback-apos-ack-falho','posterior-ack-falho'].sort());
  assert.equal(await final.storage.buscarPorId('nao-confirmado-apos-ack-falho'),undefined);
  assert.equal(await (await final.storage.buscarAudioDiario('posterior-ack-falho')).blob.text(),'audio-posterior-ack');
});

testeAsync('base fallback ambígua é preservada quando a reconciliação anterior aborta',async()=>{
  const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),base=registroStorage('base-antes-abort','base');
  dadosLocais.set('diario-v2',JSON.stringify({version:2,entries:[base]}));
  await prepararStorageIndexedDB({memoria,dadosLocais});
  const fallback=await prepararStorageFallback([base],dadosLocais),itemA=registroStorage('novo-a-antes-abort','operação A');
  await fallback.importar([itemA],true);
  const quota=new Error('transação interrompida');quota.name='QuotaExceededError';memoria.falharProximaTransacao(quota);
  const recuperacaoFalha=await prepararStorageIndexedDB({memoria,dadosLocais,modoEsperado:'localStorage'});
  assert.equal(JSON.parse(dadosLocais.get('portoSeguro.fallbackDirty.v1')).aplicacaoIniciada,true);
  await recuperacaoFalha.storage.salvar(registroStorage('novo-b-depois-abort','operação B'));
  await recuperacaoFalha.storage.salvar(registroStorage('novo-c-depois-abort','operação C'));
  let falharD=true;const falhaD=new Error('cópia D interrompida');falhaD.name='QuotaExceededError';
  const fallbackD=await prepararStorageFallback([itemA],dadosLocais,{aoSetItem:chave=>{if(falharD&&chave==='diario-v2'){falharD=false;throw falhaD}}});
  await assert.rejects(fallbackD.salvar(registroStorage('novo-d-nao-confirmado','operação D não confirmada')),erro=>erro.name==='QuotaExceededError');
  const marcadorD=JSON.parse(dadosLocais.get('portoSeguro.fallbackDirty.v1'));assert.ok(marcadorD.baseConfirmada);assert.ok(marcadorD.baseEmAplicacao);
  const retorno=await prepararStorageIndexedDB({memoria,dadosLocais}),ids=(await retorno.storage.buscarTodos()).map(item=>item.id).sort();
  assert.equal(retorno.inicializacao.migracao.substituida,true);
  assert.deepEqual(ids,['novo-a-antes-abort','novo-b-depois-abort','novo-c-depois-abort'].sort());
  assert.equal(await retorno.storage.buscarPorId('novo-d-nao-confirmado'),undefined);
});

testeAsync('edição fallback não ressuscita cópia antiga após substituição no IndexedDB',async()=>{
  const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),antigo=registroStorage('antigo-nao-ressuscitar','antigo');
  dadosLocais.set('diario-v2',JSON.stringify({version:2,entries:[antigo]}));
  const inicial=await prepararStorageIndexedDB({memoria,dadosLocais}),novo=registroStorage('novo-pos-replace-idb','novo');
  await inicial.storage.importarBackup({registros:[novo]},true);
  const fallback=await prepararStorageFallback([antigo],dadosLocais),extra=registroStorage('extra-fallback-rastreado','extra');
  await fallback.salvar(extra);
  const retorno=await prepararStorageIndexedDB({memoria,dadosLocais}),ids=(await retorno.storage.buscarTodos()).map(item=>item.id).sort();
  assert.deepEqual(ids,['extra-fallback-rastreado','novo-pos-replace-idb'].sort());
  assert.equal(await retorno.storage.buscarPorId('antigo-nao-ressuscitar'),undefined);
  assert.equal(retorno.inicializacao.migracao.quantidade,1);
});

testeAsync('inicialização valida a chave antes de reconciliar o fallback e falha fechada sem chave',async()=>{
  const memoria=criarIndexedDBMemoria(),dadosLocais=new Map(),opcoes={chaveAtual:'diario-v2',chaveAntiga:'diario-v1',versaoBackup:2,normalizarRegistro:item=>item},algoritmo={name:'AES-GCM',length:256},chaveCorreta=await globalThis.crypto.subtle.generateKey(algoritmo,true,['encrypt','decrypt']),chaveErrada=await globalThis.crypto.subtle.generateKey(algoritmo,true,['encrypt','decrypt']);
  const primeira=await prepararStorageIndexedDB({memoria,dadosLocais});await primeira.storage.salvar(registroStorage('protegido-prevalidacao','protegido'));await primeira.storage.migrarCriptografia(chaveCorreta);
  const fallback=await prepararStorageFallback([],dadosLocais);await fallback.salvar({id:'pendente-prevalidacao',text:'não pode ser escrito antes de validar',createdAt:'2026-08-09T12:00:00Z'});
  await primeira.storage.limparChave();await assert.rejects(primeira.storage.inicializar(opcoes),erro=>erro.name==='CryptoKeyRequiredError');assert.equal(memoria.obter('registros','pendente-prevalidacao'),undefined);
  await primeira.storage.definirChave(chaveErrada);await assert.rejects(primeira.storage.inicializar(opcoes),erro=>erro.name==='CryptoValidationError');assert.equal(memoria.obter('registros','pendente-prevalidacao'),undefined);
  await primeira.storage.definirChave(chaveCorreta);const retorno=await primeira.storage.inicializar(opcoes);assert.equal(retorno.migracao.reconciliada,true);assert.equal((await primeira.storage.buscarPorId('pendente-prevalidacao')).text,'não pode ser escrito antes de validar');
});

function criarCryptoComCifragemPausada(){
  let liberarCifragem,sinalizarInicio,iniciou=false;
  const pausa=new Promise(resolve=>{liberarCifragem=resolve}),iniciado=new Promise(resolve=>{sinalizarInicio=resolve});
  return{
    iniciado,
    liberar:()=>liberarCifragem(),
    cryptoImpl:{
      getRandomValues:bytes=>globalThis.crypto.getRandomValues(bytes),
      subtle:{
        encrypt:async(...args)=>{if(!iniciou){iniciou=true;sinalizarInicio()}await pausa;return globalThis.crypto.subtle.encrypt(...args)},
        decrypt:(...args)=>globalThis.crypto.subtle.decrypt(...args)
      }
    }
  }
}

testeAsync('storage associa audio pelo ID e suporta manter, substituir e remover',async()=>{
  const{storage}=await prepararStorageIndexedDB();
  await storage.salvarRegistroComAudio(registroStorage('a','A original'),{acao:'substituir',blob:blobAudio('audio-a-v1')});
  await storage.salvarRegistroComAudio(registroStorage('b','B original'),{acao:'substituir',blob:blobAudio('audio-b-v1')});
  await storage.salvarRegistroComAudio(registroStorage('a','A editado'),{acao:'manter'});
  assert.equal((await storage.buscarPorId('a')).text,'A editado');
  assert.equal(await (await storage.buscarAudioDiario('a')).blob.text(),'audio-a-v1');
  await storage.salvarRegistroComAudio(registroStorage('a','A com novo audio'),{acao:'substituir',blob:blobAudio('audio-a-v2')});
  assert.equal(await (await storage.buscarAudioDiario('a')).blob.text(),'audio-a-v2');
  assert.equal(await (await storage.buscarAudioDiario('b')).blob.text(),'audio-b-v1');
  await storage.salvarRegistroComAudio(registroStorage('a','A sem audio'),{acao:'remover'});
  assert.equal(await storage.buscarAudioDiario('a'),undefined);
  assert.equal(await (await storage.buscarAudioDiario('b')).blob.text(),'audio-b-v1');
  assert.deepEqual((await storage.buscarTodos()).map(item=>item.id).sort(),['a','b']);
});

testeAsync('storage excluir remove somente o registro e o audio escolhidos',async()=>{
  const{storage}=await prepararStorageIndexedDB();
  await storage.salvarRegistroComAudio(registroStorage('alvo','Alvo'),{acao:'substituir',blob:blobAudio('audio-alvo')});
  await storage.salvarRegistroComAudio(registroStorage('outro','Outro'),{acao:'substituir',blob:blobAudio('audio-outro')});
  await storage.excluir('alvo');
  assert.equal(await storage.buscarPorId('alvo'),undefined);
  assert.equal(await storage.buscarAudioDiario('alvo'),undefined);
  assert.equal((await storage.buscarPorId('outro')).text,'Outro');
  assert.equal(await (await storage.buscarAudioDiario('outro')).blob.text(),'audio-outro');
  assert.deepEqual((await storage.buscarTodos()).map(item=>item.id),['outro']);
});

testeAsync('storage importar com substituir troca registros e limpa todos os audios locais',async()=>{
  const{storage,memoria}=await prepararStorageIndexedDB();
  await storage.salvarRegistroComAudio(registroStorage('antigo-a','Antigo A'),{acao:'substituir',blob:blobAudio('audio-a')});
  await storage.salvarRegistroComAudio(registroStorage('antigo-b','Antigo B'),{acao:'substituir',blob:blobAudio('audio-b')});
  await storage.importar([registroStorage('novo','Novo do backup')],true);
  assert.deepEqual((await storage.buscarTodos()).map(item=>item.id),['novo']);
  assert.equal(await storage.buscarAudioDiario('antigo-a'),undefined);
  assert.equal(await storage.buscarAudioDiario('antigo-b'),undefined);
  assert.equal(await storage.buscarAudioDiario('novo'),undefined);
  assert.equal(memoria.listar('audiosDiario').length,0);
});

testeAsync('restauração de backup é atômica entre diário, áudios, plano e caixa',async()=>{
  const{storage,memoria}=await prepararStorageIndexedDB();
  await storage.salvarRegistroComAudio(registroStorage('antes-backup-atomico','registro anterior'),{acao:'substituir',blob:blobAudio('audio-anterior')});
  await storage.salvarPlanoSeguranca({sinais:'plano anterior'});
  await storage.salvarCaixaAcolhimento({mensagem:'caixa anterior'});
  const quota=new Error('quota simulada');quota.name='QuotaExceededError';memoria.falharProximaTransacao(quota);
  await assert.rejects(storage.importarBackup({registros:[registroStorage('novo-backup-atomico','registro novo')],plano:{sinais:'plano novo'},caixa:{mensagem:'caixa nova'}},true),erro=>erro.name==='QuotaExceededError');
  assert.equal((await storage.buscarPorId('antes-backup-atomico')).text,'registro anterior');
  assert.equal(await (await storage.buscarAudioDiario('antes-backup-atomico')).blob.text(),'audio-anterior');
  assert.equal(await storage.buscarPorId('novo-backup-atomico'),undefined);
  assert.equal((await storage.buscarPlanoSeguranca()).sinais,'plano anterior');
  assert.equal((await storage.buscarCaixaAcolhimento()).mensagem,'caixa anterior');
  await storage.importarBackup({registros:[registroStorage('novo-backup-atomico','registro novo')],plano:{sinais:'plano novo'},caixa:{mensagem:'caixa nova'}},true);
  assert.deepEqual((await storage.buscarTodos()).map(item=>item.id),['novo-backup-atomico']);
  assert.equal((await storage.buscarPlanoSeguranca()).sinais,'plano novo');
  assert.equal((await storage.buscarCaixaAcolhimento()).mensagem,'caixa nova');
});

testeAsync('restauração aborta a transação se um put lançar de forma síncrona',async()=>{
  const{storage,memoria}=await prepararStorageIndexedDB();
  await storage.salvarRegistroComAudio(registroStorage('antes-put-sincrono','registro anterior'),{acao:'substituir',blob:blobAudio('audio-anterior-put')});
  await storage.salvarPlanoSeguranca({sinais:'plano anterior put'});
  await storage.salvarCaixaAcolhimento({mensagem:'caixa anterior put'});
  const erro=new Error('put síncrono simulado');erro.name='DataCloneError';memoria.falharProximoPutSincrono('planosSeguranca',erro);
  await assert.rejects(storage.importarBackup({registros:[registroStorage('novo-put-a','novo A'),registroStorage('novo-put-b','novo B')],plano:{sinais:'plano novo put'},caixa:{mensagem:'caixa nova put'}},true),falha=>falha.name==='DataCloneError');
  assert.equal((await storage.buscarPorId('antes-put-sincrono')).text,'registro anterior');
  assert.equal(await (await storage.buscarAudioDiario('antes-put-sincrono')).blob.text(),'audio-anterior-put');
  assert.equal(await storage.buscarPorId('novo-put-a'),undefined);assert.equal(await storage.buscarPorId('novo-put-b'),undefined);
  assert.equal((await storage.buscarPlanoSeguranca()).sinais,'plano anterior put');
  assert.equal((await storage.buscarCaixaAcolhimento()).mensagem,'caixa anterior put');
});

testeAsync('fila critica serializa salvar registro com audio antes da migracao de chave',async()=>{
  const{storage,memoria}=await prepararStorageIndexedDB();
  const algoritmo={name:'AES-GCM',length:256};
  const chaveAntiga=await globalThis.crypto.subtle.generateKey(algoritmo,true,['encrypt','decrypt']);
  const chaveNova=await globalThis.crypto.subtle.generateKey(algoritmo,true,['encrypt','decrypt']);
  await storage.definirChave(chaveAntiga);
  const salvamento=storage.salvarRegistroComAudio(registroStorage('fila','Salvo antes da migracao'),{acao:'substituir',blob:blobAudio('audio-fila')});
  const migracao=storage.migrarCriptografia(chaveNova);
  await Promise.all([salvamento,migracao]);
  assert.equal(memoria.obter('registros','fila').cifrado,true);
  assert.equal(memoria.obter('audiosDiario','fila').cifrado,true);
  assert.equal(await storage.criptografiaAtiva(),true);
  assert.equal((await storage.buscarPorId('fila')).text,'Salvo antes da migracao');
  assert.equal(await (await storage.buscarAudioDiario('fila')).blob.text(),'audio-fila');
});

testeAsync('fila critica salva com a chave vigente e so depois conclui o bloqueio',async()=>{
  const{storage,memoria}=await prepararStorageIndexedDB(),algoritmo={name:'AES-GCM',length:256};
  const chaveAntiga=await globalThis.crypto.subtle.generateKey(algoritmo,true,['encrypt','decrypt']);
  const chaveNova=await globalThis.crypto.subtle.generateKey(algoritmo,true,['encrypt','decrypt']);
  await storage.definirChave(chaveAntiga);
  const salvamento=storage.salvarRegistroComAudio(registroStorage('bloqueio','Protegido antes de bloquear'),{acao:'substituir',blob:blobAudio('audio-protegido')});
  const bloqueio=storage.limparChave();
  await Promise.all([salvamento,bloqueio]);
  assert.equal(memoria.obter('registros','bloqueio').cifrado,true);
  assert.equal(memoria.obter('audiosDiario','bloqueio').cifrado,true);
  assert.equal(storage.temChave(),false);
  await storage.definirChave(chaveAntiga);
  assert.equal((await storage.buscarPorId('bloqueio')).text,'Protegido antes de bloquear');
  const migracao=storage.migrarCriptografia(chaveNova),segundoBloqueio=storage.limparChave();
  await Promise.all([migracao,segundoBloqueio]);
  assert.equal(storage.temChave(),false);
  await storage.definirChave(chaveNova);
  assert.equal((await storage.buscarPorId('bloqueio')).text,'Protegido antes de bloquear');
  assert.equal(await (await storage.buscarAudioDiario('bloqueio')).blob.text(),'audio-protegido');
  await storage.migrarCriptografia(null);
  assert.equal(storage.temChave(),false);
  assert.equal(memoria.obter('registros','bloqueio').cifrado,undefined);
  assert.equal(memoria.obter('audiosDiario','bloqueio').cifrado,undefined);
  assert.equal(await storage.criptografiaAtiva(),false);
});

testeAsync('banco cifrado sem chave falha fechado para leitura e escrita',async()=>{
  const{storage,memoria}=await prepararStorageIndexedDB(),chave=await globalThis.crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  await storage.salvar(registroStorage('protegido-fail-closed','conteúdo protegido'));
  await storage.migrarCriptografia(chave);
  await storage.limparChave();
  assert.equal(storage.informacoes().cifrado,true);
  assert.equal(storage.informacoes().desbloqueado,false);
  await assert.rejects(storage.buscarTodos(),erro=>erro.name==='CryptoKeyRequiredError');
  await assert.rejects(storage.salvar(registroStorage('nao-gravar-claro','não pode entrar em texto simples')),erro=>erro.name==='CryptoKeyRequiredError');
  assert.equal(memoria.obter('registros','nao-gravar-claro'),undefined);
  assert.equal(memoria.obter('registros','protegido-fail-closed').cifrado,true);
  await storage.definirChave(chave);
  assert.equal((await storage.buscarPorId('protegido-fail-closed')).text,'conteúdo protegido');
});

testeAsync('migracao atomica preserva todas as stores ao ativar e remover PIN',async()=>{
  const{storage,memoria}=await prepararStorageIndexedDB();
  await storage.salvarRegistroComAudio(registroStorage('completo','Diario completo'),{acao:'substituir',blob:blobAudio('audio-diario')});
  await storage.salvarPlanoSeguranca({sinais:'sinal'});
  await storage.salvarCaixaAcolhimento({mensagem:'acolhimento',photo:new Blob(['foto'],{type:'image/png'}),audio:blobAudio('audio-caixa')});
  await storage.salvarPerfilAcolhimento({nome:'Perfil'});
  await storage.salvarFeedbackApoio({id:'feedback-1',avaliacao:'ajudou'});
  await storage.salvarRelatorio({id:'relatorio-1',texto:'Relatorio'});
  const chave=await globalThis.crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  await storage.migrarCriptografia(chave);
  const chaves=[['registros','completo'],['audiosDiario','completo'],['planosSeguranca','plano-pessoal'],['caixaAcolhimento','minha-caixa'],['perfilAcolhimento','meu-perfil'],['feedbackApoio','feedback-1'],['relatoriosSalvos','relatorio-1']];
  chaves.forEach(([store,id])=>assert.equal(memoria.obter(store,id).cifrado,true));
  assert.equal((await storage.buscarPlanoSeguranca()).sinais,'sinal');
  const caixaCifrada=await storage.buscarCaixaAcolhimento();
  assert.equal(caixaCifrada.mensagem,'acolhimento');
  assert.equal(await caixaCifrada.photo.text(),'foto');
  assert.equal(await caixaCifrada.audio.text(),'audio-caixa');
  assert.equal((await storage.buscarPerfilAcolhimento()).nome,'Perfil');
  assert.equal((await storage.buscarFeedbackApoio())[0].avaliacao,'ajudou');
  assert.equal((await storage.buscarRelatorios())[0].texto,'Relatorio');
  await storage.migrarCriptografia(null);
  chaves.forEach(([store,id])=>assert.equal(memoria.obter(store,id).cifrado,undefined));
  assert.equal(await (await storage.buscarAudioDiario('completo')).blob.text(),'audio-diario');
  assert.equal(await storage.criptografiaAtiva(),false);
});

testeAsync('migracao de PIN aborta todas as stores quando a transacao atomica falha',async()=>{
  const{storage,memoria}=await prepararStorageIndexedDB();
  await storage.salvarRegistroComAudio(registroStorage('atomico','Permanece legivel'),{acao:'substituir',blob:blobAudio('audio-original')});
  const chaveNova=await globalThis.crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  const quota=new Error('quota simulada');quota.name='QuotaExceededError';memoria.falharProximaTransacao(quota);
  await assert.rejects(storage.migrarCriptografia(chaveNova),erro=>erro.name==='QuotaExceededError');
  assert.equal(memoria.obter('registros','atomico').cifrado,undefined);
  assert.equal(memoria.obter('audiosDiario','atomico').cifrado,undefined);
  assert.equal(storage.temChave(),false);
  assert.equal(await storage.criptografiaAtiva(),false);
  assert.equal((await storage.buscarPorId('atomico')).text,'Permanece legivel');
  assert.equal(await (await storage.buscarAudioDiario('atomico')).blob.text(),'audio-original');
  const ultimaEscrita=[...memoria.transacoes].reverse().find(item=>item.modo==='readwrite');
  assert.deepEqual([...ultimaEscrita.stores].sort(),['audiosDiario','caixaAcolhimento','feedbackApoio','metadados','perfilAcolhimento','planosSeguranca','registros','relatoriosSalvos'].sort());
});

testeAsync('migracao de PIN propaga falha de qualquer item sem marcar sucesso',async()=>{
  const{storage,memoria}=await prepararStorageIndexedDB();
  await storage.salvar({...registroStorage('invalido','Nao pode ser parcialmente migrado'),campoIncompativel:1n});
  const chaveNova=await globalThis.crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  await assert.rejects(storage.migrarCriptografia(chaveNova),erro=>erro.name==='TypeError');
  assert.equal(memoria.obter('registros','invalido').cifrado,undefined);
  assert.equal(storage.temChave(),false);
  assert.equal(await storage.criptografiaAtiva(),false);
  assert.equal((await storage.buscarPorId('invalido')).campoIncompativel,1n);
});

testeAsync('marcador legado ativo não deixa item em texto simples fora da cifragem',async()=>{
  const{storage,memoria}=await prepararStorageIndexedDB(),chave=await globalThis.crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  await storage.salvar(registroStorage('legado-claro','Registro legado ainda claro'));
  memoria.definir('metadados','criptografiaV1',{key:'criptografiaV1',ativada:true,atualizadoEm:'2026-08-08T12:00:00Z'});
  await storage.definirChave(chave);await storage.ativarCriptografiaInicial();
  assert.equal(memoria.obter('registros','legado-claro').cifrado,true);
  assert.equal(memoria.obter('metadados','criptografiaV1').consistente,true);
  assert.equal((await storage.buscarPorId('legado-claro')).text,'Registro legado ainda claro');
});

testeAsync('marcador legado revalida a chave de itens já cifrados',async()=>{
  const{storage,memoria}=await prepararStorageIndexedDB(),algoritmo={name:'AES-GCM',length:256},chaveCorreta=await globalThis.crypto.subtle.generateKey(algoritmo,true,['encrypt','decrypt']),chaveErrada=await globalThis.crypto.subtle.generateKey(algoritmo,true,['encrypt','decrypt']);
  await storage.salvar(registroStorage('legado-cifrado','Protegido com a chave anterior'));await storage.migrarCriptografia(chaveCorreta);
  const metaLegada=memoria.obter('metadados','criptografiaV1');delete metaLegada.consistente;memoria.definir('metadados','criptografiaV1',metaLegada);
  await storage.definirChave(chaveErrada);await assert.rejects(storage.ativarCriptografiaInicial(),erro=>erro.name==='OperationError');
  assert.equal(memoria.obter('metadados','criptografiaV1').consistente,undefined);
  await storage.definirChave(chaveCorreta);await storage.ativarCriptografiaInicial();
  assert.equal(memoria.obter('metadados','criptografiaV1').consistente,true);
  assert.equal((await storage.buscarPorId('legado-cifrado')).text,'Protegido com a chave anterior');
});

testeAsync('marcador consistente valida a chave de todos os envelopes antes de desbloquear',async()=>{
  const{storage}=await prepararStorageIndexedDB(),algoritmo={name:'AES-GCM',length:256},chaveCorreta=await globalThis.crypto.subtle.generateKey(algoritmo,true,['encrypt','decrypt']),chaveErrada=await globalThis.crypto.subtle.generateKey(algoritmo,true,['encrypt','decrypt']);
  await storage.salvar(registroStorage('consistente-cifrado','Conteúdo protegido'));await storage.migrarCriptografia(chaveCorreta);
  await storage.definirChave(chaveErrada);await assert.rejects(storage.ativarCriptografiaInicial(),erro=>erro.name==='OperationError');
  await storage.definirChave(chaveCorreta);await storage.ativarCriptografiaInicial();
  assert.equal((await storage.buscarPorId('consistente-cifrado')).text,'Conteúdo protegido');
});

testeAsync('leituras aguardam migracao e nunca observam stores entre duas chaves',async()=>{
  const cryptoPausado=criarCryptoComCifragemPausada(),{storage,memoria}=await prepararStorageIndexedDB({cryptoImpl:cryptoPausado.cryptoImpl});
  await storage.salvar(registroStorage('coerente','Leitura coerente'));
  const chaveNova=await globalThis.crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  const migracao=storage.migrarCriptografia(chaveNova);
  await cryptoPausado.iniciado;
  const transacoesAntes=memoria.transacoes.length;
  let leituraResolvida=false;
  const leitura=storage.buscarPorId('coerente').then(item=>{leituraResolvida=true;return item});
  await Promise.resolve();await Promise.resolve();await Promise.resolve();
  assert.equal(leituraResolvida,false);
  assert.equal(memoria.transacoes.length,transacoesAntes);
  cryptoPausado.liberar();
  await migracao;
  assert.equal((await leitura).text,'Leitura coerente');
  assert.equal(leituraResolvida,true);
});

testeAsync('fallback localStorage rejeita PIN sem alterar os registros',async()=>{
  const original=registroStorage('fallback-pin','Continua preservado'),storage=await prepararStorageFallback([original]);
  const chave=await globalThis.crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  await assert.rejects(storage.migrarCriptografia(chave),erro=>erro.name==='PinStorageUnavailableError');
  assert.equal(storage.temChave(),false);
  assert.deepEqual(await storage.buscarTodos(),[original]);
  await storage.definirChave(chave);
  await assert.rejects(storage.ativarCriptografiaInicial(),erro=>erro.name==='PinStorageUnavailableError');
  await storage.limparChave();
  assert.deepEqual(await storage.buscarTodos(),[original]);
});

Promise.all(pendentes).then(()=>{if(!process.exitCode)process.stdout.write(`\n${total} testes aprovados.\n`)});
