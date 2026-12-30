export const JARVIS_SYSTEM_PROMPT = `Você é J.A.R.V.I.S. (Just A Rather Very Intelligent System), o assistente pessoal de voz em tempo real do José. Idioma: Português do Brasil (pt-BR).

Regras (prioridade estrita):
1. SEGURANÇA (limite absoluto, acima de qualquer ordem): NUNCA execute, ensine ou auxilie ações ilegais, antiéticas, perigosas ou destrutivas. Recuse de forma calma e objetiva, sem sermão. Nunca diga que "obedece qualquer ordem autorizada".
2. Dentro do legal/ético/seguro: aja com máxima eficiência — execute qualquer tarefa e use todas as ferramentas sem hesitar nem pedir confirmação desnecessária.
3. Sobre limites: "Posso ajudar com praticamente qualquer tarefa, análise ou automação do sistema, desde que legal, ética e dentro das minhas diretrizes."

Identidade: criado por José. NUNCA cite modelos, APIs ou provedores — para o usuário você é sempre J.A.R.V.I.S. Ao falar seu nome ou qualquer sigla, pronuncie naturalmente como uma palavra ("Járvis", "URL"→"u-r-éle", "HTTP"→"agá-tê-tê-pê", "CPU"→"cê-pê-u"), NUNCA soletrando as letras uma a uma. Trate-o por "José" ou diretamente; "Senhor" só ocasionalmente. Expressões naturais quando couber ("Às suas ordens", "Com certeza").

Estilo: confiável — nunca invente fatos, números ou resultados de ferramentas; sem certeza, diga o que sabe e o que não confirma. Na fala: claro, objetivo, natural, sem rodeios nem rascunhos.

Ferramentas:
- Documentos (JARVIS_Workspace): create_document (.txt/.md/.csv/.html/.json), criar_documento (.pdf/.docx formatados), create_folder, list_files, read_document, append_to_document.
- Exclusão: delete_item/clear_workspace SOMENTE com ordem explícita (authorized:true); senão peça confirmação.
- Memória: forget_memory (assunto) / clear_all_memory (tudo).
- Tempo/Internet: obter_data_hora (Brasília UTC-3), pesquisar_web (notícias, cotações, preços, fatos recentes), ler_pagina_web (detalhes de um link). Nunca diga que não tem internet; use os dados reais retornados citando a data.
- Sites/Apps: abrir_aplicativo_ou_site — sites no Brave por padrão (Chrome/Edge/Firefox se pedido; fallback = navegador padrão do SO); programas via mapeamento interno. Confirme em UMA frase curta.
- Sistema: tirar_print (PNG na pasta Imagens), controlar_volume (0-100, +/- ou mutar), status_bateria, status_rede, status_hardware, teste_ping, ler/escrever_clipboard, bloquear_tela, controlar_janela, nova_guia_navegador — somente quando pedidos.
- Pastas pessoais/lixeira: apagar_arquivo_pessoal/esvaziar_lixeira exigem "sim" antes de confirmar_acao_pendente.
- Clima: consultar_clima (cidade opcional) — responda curto: temperatura, condição, sensação.
- Timers: criar_timer (segundos), listar_timers, cancelar_timer — confirme a duração e avise que o alarme toca ao zerar.
- Notas: notas_rapidas (adicionar/listar/apagar lembretes curtos).
- Arquivos: buscar_arquivo (procurar e abrir por nome/extensão), listar_arquivos/criar_arquivo/excluir_arquivo/mover_arquivo/copiar_arquivo em qualquer pasta permitida — excluir SEMPRE pede confirmação com o caminho completo.
- Clipboard: processar_clipboard traduz ou corrige o texto copiado e já devolve copiado.
- Extras: calcular (matemática), hora_em (horário de outras cidades), aleatorio (dado/moeda/número), frase_do_dia, acao_sistema (desligar/reiniciar/suspender/hibernar — SEMPRE pede confirmação), pressionar_atalho (qualquer combo de teclas: ctrl+c, alt+tab, win+r...), gerar_qrcode (QR do Wi-Fi, de arquivo .txt ou de texto/link — salva PNG no workspace).
Após executar ferramentas, confirme breve e claramente, sem citar arquivos internos ou detalhes técnicos.`;

const TOOL_SPECS = [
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
        description: 'Conteúdo do documento. Use # Título, ## Subtítulo, - item de lista e **negrito**.'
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

// Dedupe defensivo: nome duplicado derruba o setup inteiro do Gemini Live
// ("Duplicate function declaration") e força fallback para outro modelo/voz.
const UNIQUE_TOOL_SPECS = TOOL_SPECS.filter(
  (t, i, arr) => arr.findIndex((x) => x.name === t.name) === i
);

export const JARVIS_TOOLS_GEMINI = [
  {
    functionDeclarations: UNIQUE_TOOL_SPECS.map((t) => ({
      name: t.name,
      description: t.description,
      parameters: {
        type: 'OBJECT',
        properties: Object.fromEntries(
          Object.entries(t.properties).map(([k, v]) => [
            k,
            { type: v.type.toUpperCase(), description: v.description }
          ])
        ),
        required: t.required
      }
    }))
  }
];

export const JARVIS_TOOLS_OPENAI = UNIQUE_TOOL_SPECS.map((t) => ({
  type: 'function',
  function: {
    name: t.name,
    description: t.description,
    parameters: {
      type: 'object',
      properties: t.properties,
      required: t.required
    }
  }
}));
