import {
  resolveSiteUrl,
  resolveApp,
  looksLikeUrl,
  normalizeKey
} from '../../JARVIS_Server/config/appsConfig.js';

/**
 * Detector de intenção local (regex pt-BR) usado como fallback quando o
 * modelo de IA ativo não suporta Tool Calling (ex.: Hugging Face).
 * Retorna { tool, args } ou null.
 */

function norm(text) {
  return normalizeKey(text);
}

function extractAfterVerb(t, verbs) {
  const re = new RegExp(`\\b(?:${verbs})\\b[\\s,]*(?:o|a|os|as|um|uma|ai|pra mim|por favor)*[\\s,]*(.+)$`, 'i');
  const m = t.match(re);
  return m ? m[1].trim() : null;
}

function parseDurationSeconds(t) {
  // Soma todas as ocorrências de "N unidade" (seg/min/h)
  const re = /(\d+(?:[.,]\d+)?)\s*(segundos?|seg|s|minutos?|min|m|horas?|hrs?|h)\b/g;
  let total = 0;
  let m;
  while ((m = re.exec(t)) !== null) {
    const n = parseFloat(m[1].replace(',', '.'));
    const unit = m[2];
    if (/^h/.test(unit)) total += n * 3600;
    else if (/^m/.test(unit)) total += n * 60;
    else total += n;
  }
  return total > 0 ? Math.round(total) : null;
}

function firstNumber(t) {
  const m = t.match(/(\d{1,3})/);
  return m ? parseInt(m[1], 10) : null;
}

export function detectIntent(rawText) {
  const t = norm(rawText);
  if (!t || t.length < 3) return null;

  /* ---------- Energia do PC (desligar/reiniciar/suspender/hibernar) ---------- */
  if (/\b(desliga|desligar|desligue|shutdown|reinicia|reiniciar|reinicie|restart|suspende|suspender|suspenda|hiberna|hibernar|hiberne|sleep|dormir)\b/.test(t) &&
      /\b(pc|computador|maquina|máquina|sistema|notebook|laptop)\b|^desliga|^reinicia|^suspende|^hiberna/.test(t)) {
    if (/\b(reinicia|reiniciar|reinicie|restart)\b/.test(t)) return { tool: 'acao_sistema', args: { acao: 'reiniciar' } };
    if (/\b(suspende|suspender|suspenda|sleep|dormir)\b/.test(t)) return { tool: 'acao_sistema', args: { acao: 'suspender' } };
    if (/\b(hiberna|hibernar|hiberne)\b/.test(t)) return { tool: 'acao_sistema', args: { acao: 'hibernar' } };
    return { tool: 'acao_sistema', args: { acao: 'desligar' } };
  }

  /* ---------- Calculadora ---------- */
  if (/\b(quanto (e|eh|é|da|dá|sera|será)|calcula|calcule|resolve|some|subtraia|multiplique|divida|dividir|raiz|porcentagem|%)\b/.test(t) &&
      /[\d]/.test(t) && /[+\-*/%^]|\b(vezes|de|e)\b/.test(t)) {
    return { tool: 'calcular', args: { expressao: rawText.trim() } };
  }

  /* ---------- Hora em outro fuso ---------- */
  if (/\b(que horas|hora|horario|horário|sao horas|são horas)\b/.test(t) &&
      /\b(em|no|na)\s+[a-zà-ú]/.test(t) &&
      !/\b(aqui|agora|brasil|brasilia|brasilia)\b/.test(t)) {
    const place = t.match(/\b(?:em|no|na)\s+(.+)$/)?.[1]
      ?.replace(/\b(agora|hoje|por favor|sao|são|horas?|horario|horário|que|o|a|do|da)\b/g, ' ')
      .replace(/\s+/g, ' ').trim();
    if (place && place.length >= 2) return { tool: 'hora_em', args: { fuso: place } };
  }

  /* ---------- Jogos aleatórios ---------- */
  if (/\b(joga|jogue|rola|role|gira|gire|sorteia|sorteie|sortear)\b/.test(t) &&
      /\b(dado|dados|moeda|moedas|cara ou coroa|numero|número|aleatorio|aleatório)\b/.test(t)) {
    if (/\b(moeda|cara|coroa)\b/.test(t)) return { tool: 'aleatorio', args: { tipo: 'moeda' } };
    if (/\b(numero|número)\b/.test(t)) {
      const nums = rawText.match(/\d+/g);
      return { tool: 'aleatorio', args: nums && nums.length >= 2 ? { tipo: 'numero', min: +nums[0], max: +nums[1] } : { tipo: 'numero' } };
    }
    const facesM = t.match(/(\d+)\s*(?:lados|faces|dado)/);
    return { tool: 'aleatorio', args: facesM ? { tipo: 'dado', faces: +facesM[1] } : { tipo: 'dado' } };
  }

  /* ---------- Frase do dia ---------- */
  if (/\b(frase|citacao|citação|motivacao|motivação|inspiracao|inspiração|pensamento)\b/.test(t) &&
      /\b(do dia|de hoje|motivacional|inspiradora|aleatoria|aleatória)\b/.test(t)) {
    return { tool: 'frase_do_dia', args: {} };
  }

  /* ---------- Atalhos de teclado (ctrl+c, alt+tab, win+r...) ---------- */
  // Só dispara com modificador presente (ctrl/alt/shift/win) — evita falsos
  // positivos como "aperta o enter" virar "o+enter".
  const SC_TRIGGER = /\b(atalho|tecla|pressiona|aperta|combina|simula)\b/.test(t);
  if (SC_TRIGGER) {
    const SC_TOKEN_RE = /\b(ctrl|control|alt|shift|win|windows|super|meta|cmd|command|esc|escape|enter|return|tab|space|espaco|backspace|delete|del|insert|ins|home|end|pageup|pagedown|up|down|left|right|printscreen|prtsc|pause|break|capslock|numlock|scrolllock|menu|apps|f\d{1,2}|[a-z0-9])\b/gi;
    const SC_STOP = new Set(['e', 'o', 'a', 'de', 'do', 'da', 'no', 'na', 'em', 'um', 'uma', 'que', 'se', 'ou', 'para', 'com', 'por', 'sem', 'sob', 'sobre', 'tecla', 'atalho']);
    const tokens = (t.match(SC_TOKEN_RE) || [])
      .map((x) => x.toLowerCase())
      .filter((x) => !SC_STOP.has(x));
    const hasMod = tokens.some((x) => /^(ctrl|control|alt|shift|win|windows|super|meta|cmd|command)$/.test(x));
    if (hasMod && tokens.length >= 2 && tokens.length <= 6) {
      const combo = tokens
        .join('+')
        .replace(/control/g, 'ctrl').replace(/windows/g, 'win').replace(/command/g, 'win')
        .replace(/escape/g, 'esc').replace(/return/g, 'enter').replace(/espaco/g, 'space')
        .replace(/pageup/g, 'pageup').replace(/pagedown/g, 'pagedown')
        .replace(/printscreen/g, 'printscreen');
      return { tool: 'pressionar_atalho', args: { teclas: combo } };
    }
  }

  /* ---------- QR Code ---------- */
  if (/\b(qr\s*code|qrcode|qr code|codigo qr)\b/i.test(t)) {
    if (/\b(wifi|wi-fi|rede|internet)\b/i.test(t)) return { tool: 'gerar_qrcode', args: { modo: 'wifi' } };
    if (/\b(arquivo|ficheiro|txt|texto do arquivo)\b/i.test(t)) {
      const p = rawText.match(/[A-Za-z]:\\[^"']+|\/[^"']+|~[/\\][^"']+/);
      if (p) return { tool: 'gerar_qrcode', args: { modo: 'arquivo', caminho: p[0].trim() } };
    }
    const content = rawText
      .replace(/.*?\b(?:qr\s*code|qrcode|codigo qr)\b/i, '')
      .replace(/\b(gera|gere|gerar|cria|crie|criar|faz|faca|fazer|um|uma|o|a|de|do|da|para|pra|por favor|pfv?)\b/gi, ' ')
      .replace(/\s+/g, ' ').trim();
    return { tool: 'gerar_qrcode', args: { modo: 'texto', conteudo: content || rawText } };
  }

  /* ---------- Confirmação de ações pendentes (prioridade alta) ---------- */
  const trimmedRaw = rawText.trim();
  if (/^(n[ãa]o|cancela|cancelar|deixa|esquece|negativo|cancela acao|cancela a[çc][ãa]o)[.! ]*$/i.test(trimmedRaw)) {
    return { tool: 'confirmar_acao_pendente', args: { confirmar: false } };
  }
  if (/^(sim|confirmo|confirma|confirmar|pode confirmar|pode sim|pode excluir|exclui|excluir|manda ver|autorizo|autorizado|quero sim|pode ser|sim pode|confirmo sim|pode apagar|apaga|apagar|pode deletar|deleta|deletar)[.! ]*$/i.test(trimmedRaw)) {
    return { tool: 'confirmar_acao_pendente', args: { confirmar: true } };
  }

  /* ---------- Bloquear tela ---------- */
  if (/\b(bloqueia|bloquear|bloqueie|trava|travar|trancar|lock)\b/.test(t) &&
      /\b(tela|screen|pc|computador|sessao|sessão)\b|^lock\b/.test(t)) {
    return { tool: 'bloquear_tela', args: {} };
  }

  /* ---------- Print / captura de tela ---------- */
  if (/\b(print|prints|screenshot|captura de tela|captura a tela|tira um print|tire um print|printa|printar|foto da tela)\b/.test(t)) {
    return { tool: 'tirar_print', args: {} };
  }

  /* ---------- Bateria / energia ---------- */
  if (/\b(bateria|battery|energia|tomada|carregador|esta carregando|ta carregando|no carregador)\b/.test(t)) {
    return { tool: 'status_bateria', args: {} };
  }

  /* ---------- Área de transferência ---------- */
  if (/\b(area de transferencia|clipboard)\b/.test(t)) {
    if (/\b(copia|copiar|copie|guarda|salva|escreve|escrever|poe|coloca|bota|manda)\b/.test(t)) {
      // "copia X para a área de transferência" -> extrai o trecho central
      let payload = t
        .replace(/\b(area de transferencia|clipboard)\b/g, ' ')
        .replace(/\b(copia|copiar|copie|guarda|salva|escreve|escrever|poe|coloca|bota|manda|para|pra|no|na|o|a|um|uma|por favor)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return { tool: 'escrever_clipboard', args: { texto: payload } };
    }
    return { tool: 'ler_clipboard', args: {} };
  }

  /* ---------- Timers ---------- */
  if (/\b(timer|timers|temporizador|contagem regressiva|cronometro|cronômetro)\b/.test(t)) {
    if (/\b(cancela|cancelar|cancele|para|parar|pare|remove|exclui|apaga)\b/.test(t)) {
      return { tool: 'cancelar_timer', args: {} };
    }
    if (/\b(lista|listar|liste|quais|mostra|mostrar|tem algum|ativos)\b/.test(t)) {
      return { tool: 'listar_timers', args: {} };
    }
    const secs = parseDurationSeconds(t);
    if (secs) {
      const rotulo = t
        .replace(/\b(timer|timers|temporizador|contagem regressiva|cronometro|cronômetro|cria|criar|crie|de|da|do|em|por|favor)\b/g, ' ')
        .replace(/\d+(?:[.,]\d+)?\s*(segundos?|seg|s|minutos?|min|m|horas?|hrs?|h)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return { tool: 'criar_timer', args: { segundos: secs, rotulo: rotulo || undefined } };
    }
  }

  /* ---------- Clima ---------- */
  if (/\b(clima|tempo|temperatura|previsao|sensacao termica|como esta o tempo|como ta o tempo)\b/.test(t)) {
    let cidade;
    const cityMatch = t.match(/\b(?:em|de|para|no|na)\s+([a-zà-ú][a-zà-ú\s]{1,40})$/);
    if (cityMatch) {
      cidade = cityMatch[1]
        .replace(/\b(hoje|agora|por favor|o|a|tempo|clima|previsao|amanha|semana|cidade|estado|brasil|do|da)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (cidade.length < 2) cidade = undefined;
    }
    return { tool: 'consultar_clima', args: cidade ? { cidade } : {} };
  }

  /* ---------- Mudo / Volume ---------- */
  if (/\b(muta|mutar|mudo|silencia|silenciar|silencio|tira o som|bota no mudo|deixa no mudo)\b/.test(t) &&
      !/\b(desmuta|desmutar|desmudo|tira do mudo|volta o som|reativa o som|liga o som)\b/.test(t)) {
    return { tool: 'controlar_volume', args: { mutar: true } };
  }
  if (/\b(desmuta|desmutar|desmudo|tira do mudo|volta o som|reativa o som|liga o som|tira do silencio)\b/.test(t)) {
    return { tool: 'controlar_volume', args: { mutar: false } };
  }
  if (/\bvolume\b/.test(t)) {
    const num = firstNumber(t);
    if (/\b(diminui|diminuir|abaixa|abaixar|baixa|menos)\b/.test(t)) {
      return { tool: 'controlar_volume', args: { ajuste: num !== null ? -Math.abs(num) : -10 } };
    }
    if (/\b(aumenta|aumentar|sobe|subir|mais alto|maxima|maximo)\b/.test(t)) {
      return { tool: 'controlar_volume', args: { ajuste: num !== null ? Math.abs(num) : 10 } };
    }
    if (num !== null) return { tool: 'controlar_volume', args: { nivel: Math.min(100, num) } };
    return { tool: 'controlar_volume', args: {} };
  }

  /* ---------- Ping / teste de conectividade ---------- */
  if (/\bping\b/.test(t) ||
      /\b(testa|testar|verifica|checa|medir|medicao)\b.{0,25}\b(conexao|conectividade|latencia|internet|rede)\b/.test(t)) {
    const hostM = t.match(/\b(\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9][a-z0-9-]*\.[a-z]{2,})\b/);
    return { tool: 'teste_ping', args: hostM ? { target: hostM[1] } : {} };
  }

  /* ---------- Rede / Internet ---------- */
  if (/\b(internet|rede|wi-?fi|wifi|conexao|conectado|conectada|online|estou offline|caiu a internet)\b/.test(t) &&
      !/\b(abre|abrir|site|app|aplicativo|programa)\b/.test(t)) {
    return { tool: 'status_rede', args: {} };
  }

  /* ---------- Hardware ---------- */
  if (/\b(cpu|processador|memoria ram|\bram\b|gpu|placa de video|vga|hardware|desempenho|uptime|uso do pc|uso do computador)\b/.test(t)) {
    return { tool: 'status_hardware', args: {} };
  }

  /* ---------- Notas rápidas ---------- */
  if (/\b(nota|notas|lembrete|lembrar|anota|anotar|guarda isso|salva isso|memorando)\b/.test(t)) {
    if (/\b(lista|listar|liste|quais|mostra|mostrar|ver|ler)\b/.test(t) && !/\b(apaga|apagar|remove|remover)\b/.test(t)) {
      return { tool: 'notas_rapidas', args: { acao: 'listar' } };
    }
    if (/\b(apaga|apagar|apague|remove|remover|exclui|excluir|deleta|deletar)\b/.test(t)) {
      const rest = t.replace(/\b(nota|notas|lembrete|apaga|apagar|apague|remove|remover|exclui|excluir|deleta|deletar|a|o|as|os|isso|por favor|numero|número|nº|#)\b/g, ' ').replace(/\s+/g, ' ').trim();
      return { tool: 'notas_rapidas', args: { acao: 'apagar', id: rest || undefined } };
    }
    const texto = t
      .replace(/\b(anota|anotar|anote|guarda|guardar|salva|salvar|salve|cria|criar|crie|uma|um|nota|lembrete|disso|disso|que|pra|para|por favor)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { tool: 'notas_rapidas', args: { acao: 'adicionar', texto: texto || undefined } };
  }

  /* ---------- Clipboard: traduzir / corrigir ---------- */
  if (/\b(traduz|traduzir|traduza|traducao|tradução|corrige|corrigir|corrija)\b/.test(t) &&
      /\b(clipboard|area de transferencia|isso|esse texto|o texto|copiado|texto)\b/.test(t)) {
    const acao = /\b(corrige|corrigir|corrija)\b/.test(t) ? 'corrigir' : 'traduzir';
    const idiomaM = t.match(/\b(ingles|inglês|espanhol|frances|francês|alemao|alemão|italiano|japones|japonês)\b/);
    const mapa = { ingles: 'inglês', inglês: 'inglês', espanhol: 'espanhol', frances: 'francês', francês: 'francês', alemao: 'alemão', alemão: 'alemão', italiano: 'italiano', japones: 'japonês', japonês: 'japonês' };
    return { tool: 'processar_clipboard', args: { acao, idioma: idiomaM ? mapa[idiomaM[1]] || idiomaM[1] : undefined } };
  }

  /* ---------- Buscar arquivo pessoal ---------- */
  if (/\b(procura|procure|buscar|busque|encontra|encontre|encontrar|acha|ache|achar|localiza|localizar|onde esta|onde está)\b/.test(t) &&
      /\b(arquivo|ficheiro|documento|planilha|pdf|foto|imagem|video|vídeo|musica|música)\b/.test(t)) {
    let nome = extractAfterVerb(t, 'procura|procure|buscar|busque|encontra|encontre|encontrar|acha|ache|achar|localiza|localizar');
    if (nome) {
      nome = nome
        .replace(/\b(arquivo|ficheiro|documento|planilha|pdf|foto|imagem|video|vídeo|musica|música|na|no|em|de|da|do|dos|das|a|o|as|os|meu|minha|meus|minhas|por favor|pra|para|com|sem)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (nome.length >= 2) return { tool: 'buscar_arquivo', args: { nome } };
    }
  }

  /* ---------- Abrir site / aplicativo ---------- */
  const openTarget = extractAfterVerb(t, 'abre|abrir|abra|open|inicia|iniciar|executa|executar|roda|rode|lança|lanca|coloca|bota|dispara');
  if (openTarget && openTarget.length >= 2 && openTarget.length <= 80) {
    // ignora alvos que claramente são perguntas
    if (!/^(que|qual|quando|onde|como|por que|porque|quem)\b/.test(openTarget)) {
      return { tool: 'abrir_aplicativo_ou_site', args: { alvo: openTarget } };
    }
  }

  return null;
}

/** Versão "humana" do alvo para mensagens de confirmação. */
export function describeOpenTarget(alvo) {
  const site = resolveSiteUrl(alvo);
  if (site) return site.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const app = resolveApp(alvo);
  if (app) return app.id.replace(/_/g, ' ');
  if (looksLikeUrl(alvo)) return alvo;
  return alvo;
}
