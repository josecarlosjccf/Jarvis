/**
 * Tool specs — documentos, memória, tempo, clima, timers, notas e sites.
 * Parte 1 de 2 (ver systemSpecs.js). Não duplicar `name` entre os grupos.
 */

export const CORE_TOOL_SPECS = [
  {
    name: 'create_document',
    description:
      'Cria/sobrescreve documento (.txt/.md/.csv/.html/.json) em JARVIS_Workspace.',
    properties: {
      filename: {
        type: 'string',
        description: 'Nome do arquivo com extensão (.txt, .md, .csv, .html ou .json). Ex: "relatorio.md"'
      },
      content: {
        type: 'string',
        description: 'Conteúdo completo a ser gravado no documento.'
      },
      folder: {
        type: 'string',
        description: 'Subpasta opcional dentro de JARVIS_Workspace. Ex: "Projetos/Stark"'
      }
    },
    required: ['filename', 'content']
  },
  {
    name: 'create_folder',
    description: 'Cria subpasta em JARVIS_Workspace.',
    properties: {
      folder_path: {
        type: 'string',
        description: 'Caminho da subpasta a criar. Ex: "Financas" ou "Projetos/2026"'
      }
    },
    required: ['folder_path']
  },
  {
    name: 'list_files',
    description: 'Lista arquivos/subpastas de JARVIS_Workspace.',
    properties: {
      folder: {
        type: 'string',
        description: 'Subpasta opcional para listar. Deixe vazio para listar toda a JARVIS_Workspace.'
      }
    },
    required: []
  },
  {
    name: 'read_document',
    description:
      'Lê documento de JARVIS_Workspace para resumir/responder.',
    properties: {
      filepath: {
        type: 'string',
        description: 'Caminho relativo do arquivo dentro de JARVIS_Workspace. Ex: "notas.txt" ou "Projetos/plano.md"'
      }
    },
    required: ['filepath']
  },
  {
    name: 'append_to_document',
    description: 'Adiciona conteúdo ao final de documento em JARVIS_Workspace.',
    properties: {
      filepath: {
        type: 'string',
        description: 'Caminho relativo do arquivo existente.'
      },
      content: {
        type: 'string',
        description: 'Texto a acrescentar ao final do arquivo.'
      }
    },
    required: ['filepath', 'content']
  },
  {
    name: 'delete_item',
    description:
      'Apaga arquivo/subpasta de JARVIS_Workspace (somente com authorized:true).',
    properties: {
      target_path: {
        type: 'string',
        description: 'Caminho relativo do arquivo ou subpasta dentro de JARVIS_Workspace. Ex: "notas.txt" ou "Projetos"'
      },
      authorized: {
        type: 'boolean',
        description: 'Deve ser true somente quando o usuário ordenou ou autorizou apagar este item.'
      }
    },
    required: ['target_path', 'authorized']
  },
  {
    name: 'clear_workspace',
    description:
      'Limpa todo o conteúdo de JARVIS_Workspace (somente com authorized:true).',
    properties: {
      authorized: {
        type: 'boolean',
        description: 'Deve ser true somente quando o usuário autorizou explicitamente apagar tudo da JARVIS_Workspace.'
      }
    },
    required: ['authorized']
  },
  {
    name: 'forget_memory',
    description:
      'Esquece da memória registros sobre um assunto/palavra-chave.',
    properties: {
      topic: {
        type: 'string',
        description: 'Assunto, nome ou palavra-chave a ser esquecida da memória. Ex: "senha", "projeto antigo", "CPF"'
      }
    },
    required: ['topic']
  },
  {
    name: 'clear_all_memory',
    description:
      'Apaga toda a memória de conversas/fatos (somente com confirm:true).',
    properties: {
      confirm: {
        type: 'boolean',
        description: 'Defina como true quando o usuário ordenar apagar toda a memória.'
      }
    },
    required: ['confirm']
  },
  {
    name: 'obter_data_hora',
    description: 'Retorna data/hora atual de Brasília (UTC-3).',
    properties: {},
    required: []
  },
  {
    name: 'pesquisar_web',
    description:
      'Pesquisa na internet: notícias, cotações, preços, fatos recentes.',
    properties: {
      query: {
        type: 'string',
        description: 'Consulta clara e objetiva para pesquisar na web.'
      }
    },
    required: ['query']
  },
  {
    name: 'ler_pagina_web',
    description: 'Lê e extrai o texto de uma URL.',
    properties: {
      url: {
        type: 'string',
        description: 'URL completa começando com http:// ou https://'
      }
    },
    required: ['url']
  },
  {
    name: 'abrir_aplicativo_ou_site',
    description:
      'Abre site (Brave/padrão; Chrome/Edge/Firefox se pedido) ou programa instalado.',
    properties: {
      alvo: {
        type: 'string',
        description: 'Nome do site, apelido, URL ou programa pedido pelo usuário. Ex: "youtube", "github", "vscode", "calculadora".'
      }
    },
    required: ['alvo']
  },
  {
    name: 'tirar_print',
    description:
      'Captura a tela e salva .png na pasta Imagens.',
    properties: {},
    required: []
  },
  {
    name: 'consultar_clima',
    description:
      'Consulta clima/previsão de uma cidade em tempo real.',
    properties: {
      cidade: {
        type: 'string',
        description: 'Nome da cidade. Ex: "São Paulo", "Recife", "Lisboa". Omitir para a cidade padrão.'
      }
    },
    required: []
  },
  {
    name: 'criar_timer',
    description:
      'Cria timer com contagem regressiva (o alarme avisa ao zerar).',
    properties: {
      segundos: {
        type: 'number',
        description: 'Duração total em segundos (ex.: 40 segundos = 40; 40 minutos = 2400; 2 horas = 7200).'
      },
      quantidade: {
        type: 'number',
        description: 'Alternativa: quantidade (ex.: 40).'
      },
      unidade: {
        type: 'string',
        description: 'Alternativa: "segundos", "minutos" ou "horas".'
      },
      rotulo: {
        type: 'string',
        description: 'Rótulo opcional do timer (ex.: "água", "reunião").'
      }
    },
    required: []
  },
  {
    name: 'listar_timers',
    description: 'Lista timers ativos com tempo restante.',
    properties: {},
    required: []
  },
  {
    name: 'cancelar_timer',
    description: 'Cancela timer ativo por id ou posição.',
    properties: {
      timer_id: {
        type: 'string',
        description: 'ID do timer ou número de posição (1, 2...). Omitir se houver apenas um timer ativo.'
      }
    },
    required: []
  },
  {
    name: 'criar_documento',
    description:
      'Cria documento formatado (.pdf/.docx) em JARVIS_Workspace.',
    properties: {
      filename: {
        type: 'string',
        description: 'Nome do arquivo com extensão .pdf ou .docx. Ex: "relatorio.pdf"'
      },
      content: {
        type: 'string',
        description:
          'Conteúdo do documento em markdown-lite: # Título, ## Subtítulo, - item, 1. numerado, **negrito**, | tabela | markdown |, > citação, :::destaque ... ::: e blocos ```grafico {"type":"bar|line|pie|scatter","title":"...","labels":[...],"values":[...]} para gráficos matplotlib 300 DPI. Resumos padrão: texto corrido de 10-15 linhas; use tópicos só se o usuário pedir "em tópicos"/"curto"/"bem resumido".'
      },
      folder: {
        type: 'string',
        description: 'Subpasta opcional dentro de JARVIS_Workspace.'
      },
      formato: {
        type: 'string',
        description: 'Formato desejado: "pdf" ou "docx" (opcional se a extensão já indicar).'
      },
      titulo: {
        type: 'string',
        description: 'Título exibido no documento (opcional; usa o nome do arquivo se omitido).'
      },
      fonte: {
        type: 'string',
        description: 'Fonte do documento (opcional, padrão Arial). Ex: "Times New Roman"'
      },
      tamanho: {
        type: 'integer',
        description: 'Tamanho da fonte em pt (opcional, padrão 12).'
      },
      alinhamento: {
        type: 'string',
        description: 'Alinhamento do corpo: "justificar" (padrão), "esquerda", "centro" ou "direita".'
      },
      tituloAlinhamento: {
        type: 'string',
        description: 'Alinhamento dos títulos: "centro" (padrão), "esquerda" ou "direita".'
      },
      espacamento: {
        type: 'number',
        description: 'Espaçamento entre linhas (opcional, padrão 1.15; faixa 1.0–2.0).'
      },
      corTitulo: {
        type: 'string',
        description: 'Cor do título em hexadecimal sem # (opcional, padrão preto 000000).'
      },
      incluirCapa: {
        type: 'boolean',
        description: 'true para gerar página de capa com o título (padrão false).'
      },
      incluirSumario: {
        type: 'boolean',
        description: 'true para incluir sumário automático dos títulos (padrão false).'
      }
    },
    required: ['filename', 'content']
  },
  {
    name: 'ler_clipboard',
    description: 'Lê o conteúdo da área de transferência.',
    properties: {},
    required: []
  },
  {
    name: 'escrever_clipboard',
    description: 'Copia texto para a área de transferência.',
    properties: {
      texto: {
        type: 'string',
        description: 'Texto a ser copiado para a área de transferência.'
      }
    },
    required: ['texto']
  },
  {
    name: 'status_bateria',
    description: 'Informa bateria (% e carregando).',
    properties: {},
    required: []
  },
  {
    name: 'status_rede',
    description: 'Informa internet, tipo de rede, SSID e IP.',
    properties: {},
    required: []
  },
  {
    name: 'status_hardware',
    description: 'Informa CPU, RAM, GPU e uptime em uma frase.',
    properties: {},
    required: []
  },
  {
    name: 'teste_ping',
    description: 'Testa conectividade com host via ping (ms e perda).',
    properties: {
      target: { type: 'string', description: 'Host ou IP a testar (ex.: 1.1.1.1, google.com). Padrão: 1.1.1.1.' }
    },
    required: []
  },
  {
    name: 'bloquear_tela',
    description: 'Bloqueia a tela (somente quando pedido).',
    properties: {},
    required: []
  },
  {
    name: 'controlar_volume',
    description: 'Ajusta volume: nível 0-100, +/-, mutar/desmutar.',
    properties: {
      nivel: { type: 'number', description: 'Volume exato entre 0 e 100.' },
      ajuste: { type: 'number', description: 'Incremento ou decremento relativo (ex.: 10 ou -15).' },
      mutar: { type: 'boolean', description: 'true para mutar, false para desmutar.' }
    },
    required: []
  },
  {
    name: 'controlar_brilho',
    description: 'Ajusta brilho: nível 5-100 ou +/-.',
    properties: {
      nivel: { type: 'number', description: 'Brilho exato entre 5 e 100.' },
      ajuste: { type: 'number', description: 'Incremento ou decremento relativo (ex.: 15 ou -20).' }
    },
    required: []
  },
  {
    name: 'apagar_arquivo_pessoal',
    description: 'Solicita confirmação para apagar item em pasta pessoal.',
    properties: {
      pasta: { type: 'string', description: 'Nome da pasta permitida (ex.: downloads, desktop, documents).' },
      item: { type: 'string', description: 'Nome ou caminho relativo do arquivo/subpasta.' }
    },
    required: ['pasta', 'item']
  },
  {
    name: 'esvaziar_lixeira',
    description: 'Solicita confirmação para esvaziar a lixeira.',
    properties: {},
    required: []
  },
  {
    name: 'confirmar_acao_pendente',
    description: 'Confirma/cancela exclusão pendente após "sim" ou "não".',
    properties: {
      confirmar: { type: 'boolean', description: 'true para confirmar e executar, false para cancelar.' }
    },
    required: ['confirmar']
  },
  {
    name: 'controlar_janela',
    description: 'Minimiza/maximiza/restaura/fecha janela ou minimiza tudo.',
    properties: {
      acao: { type: 'string', description: 'minimizar, maximizar, restaurar, fechar ou minimizar_tudo.' },
      alvo: { type: 'string', description: 'Nome opcional da janela/processo (ex.: explorador, vscode).' }
    },
    required: ['acao']
  },
];
