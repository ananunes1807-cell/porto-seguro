'use strict';

(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (raiz) raiz.PortoSeguroAudio = api;
})(typeof window !== 'undefined' ? window : globalThis, () => {
  const LIMITE_BYTES = 8_000_000;
  const LIMITE_SEGUNDOS = 300;
  const TIPOS_PREFERIDOS = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4'
  ];

  function escolherMimeType(MediaRecorderClasse) {
    if (!MediaRecorderClasse || typeof MediaRecorderClasse.isTypeSupported !== 'function') return '';
    return TIPOS_PREFERIDOS.find(tipo => MediaRecorderClasse.isTypeSupported(tipo)) || '';
  }

  function formatarDuracao(segundos) {
    const total = Math.max(0, Math.floor(Number(segundos) || 0));
    const minutos = Math.floor(total / 60);
    return `${String(minutos).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  function mensagemErro(erro) {
    const nome = typeof erro === 'string' ? erro : erro?.name;
    if (nome === 'NotAllowedError' || nome === 'PermissionDeniedError') return 'Permissão do microfone não concedida. Você pode continuar escrevendo normalmente.';
    if (nome === 'NotFoundError' || nome === 'DevicesNotFoundError') return 'Nenhum microfone disponível foi encontrado neste dispositivo.';
    if (nome === 'NotReadableError' || nome === 'TrackStartError') return 'O microfone está indisponível ou sendo usado por outro aplicativo.';
    if (nome === 'SecurityError') return 'O navegador bloqueou o acesso ao microfone neste contexto.';
    if (nome === 'AbortError') return 'A abertura do microfone foi interrompida. Tente novamente quando quiser.';
    if (nome === 'NotSupportedError') return 'A gravação de áudio não é compatível com este navegador.';
    if (nome === 'AudioTooLargeError') return 'A gravação passou de 8 MB e foi descartada. O texto do diário continua intacto.';
    if (nome === 'EmptyAudioError') return 'Nenhum áudio válido foi capturado. Verifique o microfone e tente novamente.';
    if (nome === 'InvalidAudioError') return 'O navegador produziu um formato de áudio inválido. Nenhum áudio foi salvo e o texto continua intacto.';
    return 'A gravação foi interrompida pelo navegador. O texto do diário continua intacto.';
  }

  function validarBlob(blob, limiteBytes = LIMITE_BYTES) {
    if (!blob || typeof blob.size !== 'number' || blob.size <= 0) {
      const erro = new Error('Áudio vazio.');
      erro.name = 'EmptyAudioError';
      throw erro;
    }
    if (blob.size > limiteBytes) {
      const erro = new Error('Áudio acima do limite.');
      erro.name = 'AudioTooLargeError';
      throw erro;
    }
    if (blob.type && !String(blob.type).toLowerCase().startsWith('audio/')) {
      const erro = new Error('Formato de áudio inválido.');
      erro.name = 'InvalidAudioError';
      throw erro;
    }
    return true;
  }

  function criarControlador(opcoes = {}) {
    const mediaDevices = opcoes.mediaDevices ?? (typeof navigator !== 'undefined' ? navigator.mediaDevices : null);
    const MediaRecorderClasse = opcoes.MediaRecorderClasse ?? (typeof MediaRecorder !== 'undefined' ? MediaRecorder : null);
    const agora = opcoes.agora || (() => Date.now());
    const agendar = opcoes.agendar || ((fn, ms) => setInterval(fn, ms));
    const cancelarAgendamento = opcoes.cancelarAgendamento || (id => clearInterval(id));
    const adiar = opcoes.adiar || ((fn, ms) => setTimeout(fn, ms));
    const cancelarAdiamento = opcoes.cancelarAdiamento || (id => clearTimeout(id));
    const limiteBytes = opcoes.limiteBytes || LIMITE_BYTES;
    const limiteSegundos = opcoes.limiteSegundos || LIMITE_SEGUNDOS;
    const aoEstado = opcoes.aoEstado || (() => {});
    const aoTempo = opcoes.aoTempo || (() => {});
    const aoPronto = opcoes.aoPronto || (() => {});
    const aoErro = opcoes.aoErro || (() => {});
    const aoDescartar = opcoes.aoDescartar || (() => {});

    let estado = 'idle';
    let stream = null;
    let gravador = null;
    let partes = [];
    let tamanho = 0;
    let inicio = 0;
    let timer = null;
    let fallbackParada = null;
    let pedidoCancelado = false;
    let descartarAoParar = false;
    let motivoParada = 'manual';
    let falha = null;
    let finalizado = false;
    let geracao = 0;

    function mudarEstado(novo) {
      estado = novo;
      aoEstado(novo);
    }

    function pararTimer() {
      if (timer !== null) cancelarAgendamento(timer);
      timer = null;
      if (fallbackParada !== null) cancelarAdiamento(fallbackParada);
      fallbackParada = null;
    }

    function pararFaixasDe(origem) {
      if (origem?.getTracks) origem.getTracks().forEach(faixa => {
        try { faixa.stop(); } catch {}
      });
    }

    function pararFaixas() {
      pararFaixasDe(stream);
      stream = null;
    }

    function limparCaptura() {
      pararTimer();
      pararFaixas();
      gravador = null;
      partes = [];
      tamanho = 0;
      inicio = 0;
    }

    function concluirComErro(erro) {
      if (finalizado) return;
      finalizado = true;
      limparCaptura();
      mudarEstado('idle');
      aoErro({ erro, mensagem: mensagemErro(erro) });
    }

    function finalizar() {
      if (finalizado) return;
      pararTimer();
      pararFaixas();
      const gravadorFinal = gravador;
      gravador = null;
      if (descartarAoParar || pedidoCancelado) {
        finalizado = true;
        partes = [];
        tamanho = 0;
        mudarEstado('idle');
        aoDescartar();
        return;
      }
      if (falha) return concluirComErro(falha);
      const tipo = gravadorFinal?.mimeType || partes.find(parte => parte?.type)?.type || '';
      const blob = new Blob(partes, tipo ? { type: tipo } : undefined);
      try { validarBlob(blob, limiteBytes); }
      catch (erro) { return concluirComErro(erro); }
      const duracao = Math.max(1, Math.min(limiteSegundos, Math.round((agora() - inicio) / 1000)));
      partes = [];
      tamanho = 0;
      finalizado = true;
      mudarEstado('ready');
      aoPronto({ blob, duracao, mimeType: blob.type, motivo: motivoParada });
    }

    function solicitarParada(motivo = 'manual') {
      if (estado !== 'recording') return false;
      motivoParada = motivo;
      mudarEstado('stopping');
      try {
        if (gravador?.state && gravador.state !== 'inactive') {
          gravador.stop();
          // A finalização do Blob pode chegar depois; o microfone não precisa
          // permanecer aberto enquanto aguardamos dataavailable/onstop.
          pararFaixas();
          const gravadorEsperado=gravador,geracaoEsperada=geracao;
          // Alguns WebViews não entregam onstop após uma interrupção. O prazo é
          // amplo para receber o último chunk e evita prender a interface para sempre.
          fallbackParada=adiar(()=>{if(estado==='stopping'&&gravador===gravadorEsperado&&geracao===geracaoEsperada)finalizar()},5000);
        }
        else {
          pararFaixas();
          const gravadorEsperado=gravador,geracaoEsperada=geracao;
          fallbackParada=adiar(()=>{if(estado==='stopping'&&gravador===gravadorEsperado&&geracao===geracaoEsperada)finalizar()},500);
        }
      } catch (erro) {
        concluirComErro(erro);
      }
      return true;
    }

    async function iniciar() {
      if (estado === 'requesting' || estado === 'recording' || estado === 'stopping') return false;
      if (!mediaDevices?.getUserMedia || !MediaRecorderClasse) {
        const erro = new Error('MediaRecorder indisponível.');
        erro.name = 'NotSupportedError';
        aoErro({ erro, mensagem: mensagemErro(erro) });
        return false;
      }
      pedidoCancelado = false;
      descartarAoParar = false;
      motivoParada = 'manual';
      falha = null;
      finalizado = false;
      partes = [];
      tamanho = 0;
      const geracaoAtual = ++geracao;
      mudarEstado('requesting');
      try {
        const streamObtido = await mediaDevices.getUserMedia({ audio: true });
        if (pedidoCancelado || geracaoAtual !== geracao) {
          pararFaixasDe(streamObtido);
          if (geracaoAtual === geracao) {
            mudarEstado('idle');
            aoDescartar();
          }
          return false;
        }
        stream = streamObtido;
        const mimeType = escolherMimeType(MediaRecorderClasse);
        gravador = mimeType ? new MediaRecorderClasse(stream, { mimeType }) : new MediaRecorderClasse(stream);
        const gravadorAtual = gravador;
        gravadorAtual.ondataavailable = evento => {
          if (geracaoAtual !== geracao || gravador !== gravadorAtual) return;
          if (!evento.data?.size) return;
          tamanho += evento.data.size;
          if (tamanho > limiteBytes) {
            partes = [];
            const erro = new Error('Áudio acima do limite.');
            erro.name = 'AudioTooLargeError';
            falha = erro;
            solicitarParada('limite-tamanho');
            return;
          }
          partes.push(evento.data);
        };
        gravadorAtual.onerror = evento => {
          if (geracaoAtual !== geracao || gravador !== gravadorAtual) return;
          falha = evento?.error || new Error('Falha do MediaRecorder.');
          if (estado === 'recording') solicitarParada('erro');
          else concluirComErro(falha);
        };
        gravadorAtual.onstop = () => {
          if (geracaoAtual !== geracao || gravador !== gravadorAtual) return;
          finalizar();
        };
        stream.getTracks?.().forEach(faixa => faixa.addEventListener?.('ended', () => {
          if (geracaoAtual === geracao && gravador === gravadorAtual && estado === 'recording') solicitarParada('interrompida');
        }, { once: true }));
        inicio = agora();
        gravador.start(1000);
        mudarEstado('recording');
        aoTempo(0);
        timer = agendar(() => {
          if (geracaoAtual !== geracao || gravador !== gravadorAtual) return;
          const decorrido = Math.max(0, Math.floor((agora() - inicio) / 1000));
          aoTempo(Math.min(decorrido, limiteSegundos));
          if (decorrido >= limiteSegundos) solicitarParada('limite-duracao');
        }, 250);
        return true;
      } catch (erro) {
        if (geracaoAtual !== geracao) return false;
        concluirComErro(erro);
        return false;
      }
    }

    function descartar() {
      pedidoCancelado = true;
      descartarAoParar = true;
      if (estado === 'recording') return solicitarParada('descartada');
      if (estado === 'requesting') {
        geracao++;
        mudarEstado('idle');
        aoDescartar();
        return true;
      }
      geracao++;
      limparCaptura();
      mudarEstado('idle');
      aoDescartar();
      return true;
    }

    function interromper() {
      if (estado === 'recording') return solicitarParada('interrompida');
      if (estado === 'requesting') {
        pedidoCancelado = true;
        geracao++;
        mudarEstado('idle');
        aoDescartar();
        return true;
      }
      return false;
    }

    function liberar() {
      pedidoCancelado = true;
      descartarAoParar = true;
      finalizado = true;
      geracao++;
      if (gravador?.state && gravador.state !== 'inactive') {
        try { gravador.stop(); } catch {}
      }
      limparCaptura();
      mudarEstado('idle');
    }

    return {
      iniciar,
      parar: solicitarParada,
      descartar,
      interromper,
      liberar,
      estado: () => estado,
      estaAtivo: () => estado === 'requesting' || estado === 'recording' || estado === 'stopping'
    };
  }

  return {
    LIMITE_BYTES,
    LIMITE_SEGUNDOS,
    escolherMimeType,
    formatarDuracao,
    mensagemErro,
    validarBlob,
    criarControlador
  };
});
