'use strict';
(function (raiz, fabrica) {
  const api=fabrica();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else raiz.PortoSeguroEmotions=api;
})(typeof globalThis!=='undefined'?globalThis:this,()=>{
  const grupos=[
    {id:'agradaveis',titulo:'Agradáveis ou de acolhimento',emocoes:['Alegria','Esperança','Alívio','Gratidão','Carinho/afeto']},
    {id:'desconfortaveis',titulo:'Desconfortáveis ou intensas',emocoes:['Tristeza','Raiva','Medo','Ansiedade','Irritação','Frustração','Culpa','Vergonha','Solidão','Desânimo','Sobrecarga']},
    {id:'relacionais',titulo:'Relacionadas a vínculos',emocoes:['Saudade','Ciúme','Inveja']},
    {id:'classificar',titulo:'Difíceis de classificar',emocoes:['Confusão','Surpresa','Nojo/aversão','Neutro','Não sei identificar']}
  ];
  const descricoes={
    'Alegria':'Pode aparecer em momentos de satisfação, prazer, conexão ou quando algo importante acontece de forma positiva.',
    'Esperança':'Pode estar relacionada à percepção de que existe uma possibilidade de melhora ou um caminho a seguir.',
    'Alívio':'Pode aparecer quando uma tensão diminui, uma preocupação passa ou algo difícil é concluído.',
    'Gratidão':'Pode estar relacionada ao reconhecimento de algo recebido, vivido ou valorizado pela pessoa.',
    'Carinho/afeto':'Pode envolver proximidade, cuidado, ternura ou conexão com alguém, consigo ou com algo importante.',
    'Tristeza':'Pode aparecer diante de perdas, decepções, afastamentos ou situações percebidas como dolorosas.',
    'Raiva':'Pode surgir quando a pessoa percebe injustiça, desrespeito, invasão de limites ou impedimentos importantes.',
    'Medo':'Pode aparecer diante de ameaça, perigo, incerteza ou possibilidade de algo indesejado acontecer.',
    'Ansiedade':'Pode aparecer quando existe preocupação, tensão ou expectativa sobre algo presente ou futuro.',
    'Irritação':'Pode envolver incômodo, impaciência ou menor tolerância diante de estímulos e situações.',
    'Frustração':'Pode aparecer quando algo esperado não acontece, existem obstáculos ou repetidas tentativas não funcionam.',
    'Culpa':'Pode estar relacionada à percepção de ter feito, deixado de fazer ou desejado algo que contraria valores pessoais.',
    'Vergonha':'Pode aparecer quando a pessoa teme exposição, julgamento ou rejeição por algo sobre si ou sobre o que aconteceu.',
    'Solidão':'Pode estar relacionada à sensação de falta de conexão, companhia ou apoio, mesmo com pessoas por perto.',
    'Desânimo':'Pode envolver redução de energia, motivação ou expectativa de conseguir continuar uma tarefa ou situação.',
    'Sobrecarga':'Pode aparecer quando demandas, estímulos ou responsabilidades parecem maiores do que o possível naquele momento.',
    'Saudade':'Pode envolver falta e desejo de proximidade com uma pessoa, lugar, momento ou experiência importante.',
    'Ciúme':'Pode aparecer diante do medo de perder atenção, vínculo ou importância em uma relação.',
    'Inveja':'Pode envolver desconforto ao perceber em outra pessoa algo que também se desejaria ter ou viver.',
    'Confusão':'Pode aparecer quando é difícil compreender, organizar ou nomear pensamentos, acontecimentos ou sentimentos.',
    'Surpresa':'Pode surgir diante de algo inesperado e pode ser agradável, desconfortável ou misto.',
    'Nojo/aversão':'Pode envolver forte rejeição, repulsa ou vontade de se afastar de algo percebido como desagradável.',
    'Neutro':'Pode descrever um momento sem uma emoção marcante ou com pouca variação percebida.',
    'Não sei identificar':'É uma opção válida quando ainda não é possível nomear o que está sendo sentido.'
  };
  const regras=[
    ['Alegria',3,['feliz','alegr','contente','animad','deu certo'], 'menções a satisfação ou a algo que deu certo'],
    ['Esperança',3,['esperan','vai melhorar','ainda posso','tenho planos'], 'menções a possibilidades de melhora ou planos'],
    ['Alívio',3,['aliv','ufa','passou','mais leve'], 'menções à diminuição de uma tensão'],
    ['Gratidão',3,['grat','agradec','sou grata','sou grato'], 'menções a agradecimento ou reconhecimento'],
    ['Carinho/afeto',2,['carinho','amo ','amor','afeto','acolhid'], 'menções a afeto, cuidado ou proximidade'],
    ['Tristeza',3,['trist','chor','vazio','machuca muito','doeu emocionalmente'], 'menções a choro, vazio ou sofrimento'],
    ['Raiva',3,['raiva','ódio','odio','furiosa','furioso','revolt'], 'menções a raiva ou revolta'],
    ['Medo',3,['medo','assust','pânico','panico','ameaça','ameaca'], 'menções a medo, susto ou ameaça'],
    ['Ansiedade',3,['ansied','ancied','ancios','preocup','aperto no peito','nervos','o que vai acontecer'], 'menções a preocupação, tensão ou ao que pode acontecer'],
    ['Irritação',3,['irrit','impaciente','incomod','sem paciência','sem paciencia'], 'menções a incômodo ou impaciência'],
    ['Frustração',4,['frustr','decepcion','tentei várias vezes','tentei varias vezes','não consigo','nao consigo','não deu certo','nao deu certo'], 'menções a tentativas, obstáculos ou expectativas não atendidas'],
    ['Culpa',3,['culpa','me culpo','foi minha culpa','não deveria ter','nao deveria ter'], 'menções a culpa ou arrependimento'],
    ['Vergonha',3,['vergonh','constrang','vão me julgar','vao me julgar'], 'menções a exposição, constrangimento ou julgamento'],
    ['Solidão',4,['sozinha','sozinho','ninguém me escuta','ninguem me escuta','ninguém se importa','ninguem se importa','sem apoio','não tenho com quem','nao tenho com quem'], 'menções à falta de escuta, companhia ou apoio'],
    ['Desânimo',3,['desanim','sem vontade','não adianta','nao adianta','desistir de tentar'], 'menções à falta de vontade ou expectativa'],
    ['Sobrecarga',4,['sobrecarreg','não dou conta','nao dou conta','coisa demais','tudo ao mesmo tempo','exaust','esgot'], 'menções a demandas excessivas ou exaustão'],
    ['Saudade',3,['saudade','sinto falta'], 'menções à falta de alguém, lugar ou momento'],
    ['Ciúme',3,['ciúme','ciume','ciument'], 'menções a ciúme ou receio relacionado a um vínculo'],
    ['Inveja',3,['inveja','queria ter o que'], 'menções a desejar algo percebido em outra pessoa'],
    ['Confusão',3,['confus','não entendo','nao entendo','não sei o que sinto','nao sei o que sinto','perdida','perdido'], 'menções à dificuldade de compreender ou organizar o que acontece'],
    ['Surpresa',3,['surpres','não esperava','nao esperava','inesperad'], 'menções a algo inesperado'],
    ['Nojo/aversão',3,['nojo','repulsa','avers','me dá ânsia','me da ansia'], 'menções a repulsa ou forte rejeição']
  ];
  function normalizar(texto){return String(texto||'').toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/\s+/g,' ').trim()}
  function termoNegado(texto,termo){const escapado=termo.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),padrao=new RegExp(`\\b(?:nao|nem)\\b(?:\\s+[a-zç-]+){0,3}\\s+${escapado}`,'i');return padrao.test(texto)}
  function sugerir(texto,{limite=3,deslocamento=0}={}){
    const normalizado=normalizar(String(texto||'').slice(0,50000));if(!normalizado)return[];
    const resultados=regras.map(([nome,peso,termos,motivo],ordem)=>{const encontrados=termos.map(normalizar).filter(termo=>normalizado.includes(termo)&&!termoNegado(normalizado,termo));return{nome,pontuacao:encontrados.length*peso,motivo,ordem}}).filter(x=>x.pontuacao>0).sort((a,b)=>b.pontuacao-a.pontuacao||a.ordem-b.ordem);
    return resultados.slice(deslocamento,deslocamento+limite).map(({ordem,...item})=>item);
  }
  function todas(){return grupos.flatMap(g=>g.emocoes)}
  return{grupos,descricoes,sugerir,todas,normalizar};
});
