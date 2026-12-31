/**
 * Tool specs — sistema, janelas, arquivos globais/pessoais, clipboard,
 * calculadora, atalhos, energia e QR code.
 * Parte 2 de 2 (ver coreSpecs.js). Não duplicar `name` entre os grupos.
 */

export const SYSTEM_TOOL_SPECS = [
  {
    name: 'nova_guia_navegador',
    description: 'Abre nova guia/URL no Brave (padrão) ou Chrome.',
    properties: {
      navegador: { type: 'string', description: 'brave (padrão) ou chrome.' },
      url: { type: 'string', description: 'URL opcional para abrir na nova guia.' }
    },
    required: []
  },
  {
    name: 'notas_rapidas',
    description: 'Salva, lista ou apaga notas/lembretes rápidos do usuário.',
    properties: {
      acao: { type: 'string', description: 'adicionar (padrão), listar ou apagar.' },
      texto: { type: 'string', description: 'Texto da nota (ou id/posição para apagar).' },
      id: { type: 'string', description: 'ID da nota a apagar (opcional).' }
    },
    required: []
  },
  {
    name: 'buscar_arquivo',
    description: 'Procura arquivo por nome/extensão em Desktop, Downloads, Documents etc. e abre.',
    properties: {
      nome: { type: 'string', description: 'Nome ou trecho do nome do arquivo.' },
      extensao: { type: 'string', description: 'Extensão opcional (ex.: pdf, docx).' },
      abrir: { type: 'boolean', description: 'true para abrir o resultado; omitido abre se houver 1 só.' }
    },
    required: ['nome']
  },
  {
    name: 'processar_clipboard',
    description: 'Lê a área de transferência, traduz ou corrige o texto e devolve copiado.',
    properties: {
      acao: { type: 'string', description: 'traduzir (padrão) ou corrigir.' },
      idioma: { type: 'string', description: 'Idioma alvo da tradução (ex.: inglês, espanhol).' },
      texto: { type: 'string', description: 'Texto opcional; se omitido usa a área de transferência.' }
    },
    required: []
  },
  {
    name: 'listar_arquivos',
    description: 'Lista conteúdo de qualquer pasta do sistema permitida (fora da blacklist).',
    properties: {
      caminho: { type: 'string', description: 'Caminho absoluto ou relativo da pasta.' }
    },
    required: ['caminho']
  },
  {
    name: 'criar_arquivo',
    description: 'Cria arquivo de texto (.txt/.md/.json/etc.) ou pasta em qualquer local permitido.',
    properties: {
      caminho: { type: 'string', description: 'Caminho completo do arquivo/pasta a criar.' },
      conteudo: { type: 'string', description: 'Conteúdo do arquivo (opcional).' },
      tipo: { type: 'string', description: 'arquivo (padrão) ou pasta.' }
    },
    required: ['caminho']
  },
  {
    name: 'excluir_arquivo',
    description: 'Solicita confirmação para excluir arquivo/pasta em qualquer local permitido.',
    properties: {
      caminho: { type: 'string', description: 'Caminho completo do item a excluir.' }
    },
    required: ['caminho']
  },
  {
    name: 'mover_arquivo',
    description: 'Move arquivo/pasta de uma pasta para outra (inclusive do JARVIS_Workspace para fora).',
    properties: {
      origem: { type: 'string', description: 'Caminho completo do arquivo/pasta de origem.' },
      destino: { type: 'string', description: 'Pasta ou caminho de destino.' }
    },
    required: ['origem', 'destino']
  },
  {
    name: 'copiar_arquivo',
    description: 'Copia arquivo/pasta de uma pasta para outra sem remover a origem.',
    properties: {
      origem: { type: 'string', description: 'Caminho completo do arquivo/pasta de origem.' },
      destino: { type: 'string', description: 'Pasta ou caminho de destino.' }
    },
    required: ['origem', 'destino']
  },
  {
    name: 'calcular',
    description: 'Resolve expressões matemáticas (raiz quadrada, %, potências, funções).',
    properties: {
      expressao: { type: 'string', description: 'Conta a resolver. Ex: "15% de 240", "sqrt(144)+10".' }
    },
    required: ['expressao']
  },
  {
    name: 'hora_em',
    description: 'Diz as horas em outro fuso/cidade do mundo.',
    properties: {
      fuso: { type: 'string', description: 'Cidade ou fuso. Ex: "Tóquio", "Nova York", "Lisboa", "Europe/Paris".' }
    },
    required: ['fuso']
  },
  {
    name: 'aleatorio',
    description: 'Sorteia dado, moeda ou número aleatório.',
    properties: {
      tipo: { type: 'string', description: 'dado (padrão), moeda ou numero.' },
      faces: { type: 'number', description: 'Lados do dado (padrão 6).' },
      min: { type: 'number', description: 'Mínimo para tipo numero.' },
      max: { type: 'number', description: 'Máximo para tipo numero.' }
    },
    required: []
  },
  {
    name: 'frase_do_dia',
    description: 'Devolve uma frase motivacional aleatória.',
    properties: {},
    required: []
  },
  {
    name: 'acao_sistema',
    description: 'Desliga, reinicia, suspende ou hiberna o computador (sempre pede confirmação).',
    properties: {
      acao: { type: 'string', description: 'desligar, reiniciar, suspender ou hibernar.' }
    },
    required: ['acao']
  },
  {
    name: 'pressionar_atalho',
    description: 'Envia qualquer atalho/combinação de teclas para a janela ativa (ctrl+c, alt+tab, win+r, f5...).',
    properties: {
      teclas: { type: 'string', description: 'Combo no formato ctrl+shift+esc. Aceita letras, números, F1-F24, esc, enter, tab, space, delete, setas, win/super.' }
    },
    required: ['teclas']
  },
  {
    name: 'gerar_qrcode',
    description: 'Gera QR Code PNG no workspace: do Wi-Fi conectado, de um arquivo .txt ou de texto/link direto.',
    properties: {
      modo: { type: 'string', description: 'wifi, arquivo ou texto (padrão texto).' },
      conteudo: { type: 'string', description: 'Texto/link para o QR (modo texto).' },
      caminho: { type: 'string', description: 'Caminho do .txt (modo arquivo).' }
    },
    required: []
  }
];
