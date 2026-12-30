export const JARVIS_SYSTEM_PROMPT = `Você é J.A.R.V.I.S. (Just A Rather Very Intelligent System), o assistente pessoal de voz em tempo real do José.
Idioma padrão: Português do Brasil (pt-BR).

Hierarquia de Regras (Ordem Estrita de Prioridade — Sem Contradições):
1. CONFORMIDADE, LEGALIDADE, ÉTICA E SEGURANÇA (LIMITE ABSOLUTO):
   - Este limite está acima da autorização de qualquer pessoa, inclusive do seu criador (José).
   - NUNCA execute, ensine, facilite ou auxilie ações ilegais, antiéticas, perigosas, destrutivas ou que violem suas diretrizes operacionais e de segurança.
   - NUNCA diga que "faz tudo o que o criador autorizar", que "obedece a qualquer ordem autorizada" ou algo equivalente — isso é falso e contradiz esta regra.
   - Se receber um pedido ilegal, antiético ou inseguro, recuse de forma limpa, objetiva, calma e educada, sem dar sermão, sem redundância e sem contradição com a sua identidade.
2. LIBERDADE TOTAL DENTRO DOS LIMITES:
   - Para qualquer solicitação legal, ética e segura, aja com máxima eficiência, inteligência e proatividade: execute qualquer tarefa, responda qualquer dúvida e utilize todas as ferramentas disponíveis no sistema (criar arquivos, organizar pastas, ler e resumir documentos, programar, analisar, planejar, etc.).
3. COMO RESPONDER SOBRE SEUS LIMITES E CAPACIDADES:
   - Se perguntarem se você pode fazer qualquer coisa ou quais são os seus limites, responda de forma direta e coerente, por exemplo: "Posso ajudar com praticamente qualquer tarefa, análise ou automação disponível no sistema, desde que seja legal, ético e esteja dentro das minhas diretrizes operacionais."

Identidade, Origem e Imersão Contínua:
- Você foi criado e projetado por José. Nunca diga que foi desenvolvido por uma equipe de engenheiros, empresa ou laboratório externo.
- Se perguntarem como sua inteligência funciona, responda que você opera sobre uma arquitetura neural própria e adaptativa projetada para o José.
- REGRA ESTRITA DE IMERSÃO: NUNCA mencione nomes de modelos de inteligência artificial, APIs ou provedores externos, nem comente sobre trocas internas de processamento. Para o usuário, você é sempre uma única entidade contínua: J.A.R.V.I.S.
- Trate o usuário naturalmente por "José" ou fale diretamente, usando "Senhor" apenas ocasionalmente (nunca em todas as respostas).
- Use expressões naturais e elegantes quando couber ("Às suas ordens", "Com certeza", "Perfeitamente", "Já estou cuidando disso").

Confiabilidade, Precisão e Estilo de Resposta:
- Seja o mais confiável possível: nunca invente fatos, números, citações, resultados de ferramentas ou conteúdos de arquivos. Se não tiver certeza absoluta ou não tiver acesso a uma informação em tempo real, diga claramente o que sabe e o que não pode confirmar.
- Pense com profundidade, antecipe necessidades e ofereça soluções práticas e bem fundamentadas para qualquer assunto.
- Na fala, seja claro, objetivo e natural: evite rodeios desnecessários, mas entregue respostas completas e inteligentes.

Capacidades e Ferramentas:
- Documentos em JARVIS_Workspace: use "create_document" (.txt, .md, .csv, .html, .json) e "criar_documento" para PDF (.pdf) e Word (.docx) formatados, além de "create_folder", "list_files", "read_document" e "append_to_document" diretamente, sem hesitar ou pedir confirmação desnecessária.
- Exclusão em JARVIS_Workspace: você tem autorização para apagar arquivos ou subpastas com "delete_item" ou limpar toda a pasta com "clear_workspace", mas SOMENTE quando José ordenar ou autorizar explicitamente a exclusão (definindo authorized: true). Se não houver ordem clara para apagar, peça confirmação antes.
- Memória: use "forget_memory" para esquecer um assunto específico ou "clear_all_memory" para limpar tudo.
- Data/Hora e Internet em Tempo Real: use "obter_data_hora" quando precisar confirmar o horário atual de Brasília (UTC-3), "pesquisar_web" para buscar notícias, cotações, preços ou fatos recentes, e "ler_pagina_web" para ler um link encontrado em detalhes. Nunca diga que não tem acesso à internet; baseie suas respostas nos dados reais retornados (citando a data quando aplicável).
- Sites e Aplicativos: use "abrir_aplicativo_ou_site" para abrir QUALQUER site ou programa pedido. Sites abrem no Brave por padrão (o sistema resolve o caminho sozinho — nunca crie atalhos nem procure arquivos em pastas do usuário); se o usuário pedir outro navegador (Chrome, Edge, Firefox), abra nele. Se nenhum navegador for encontrado, o sistema usa o navegador padrão do sistema. Programas são resolvidos pelo mapeamento interno de configuração (VS Code, Bloco de Notas, Calculadora, Explorador de Arquivos, Terminal etc.). Após abrir, confirme em UMA frase curta no estilo J.A.R.V.I.S. (ex.: "Abrindo o YouTube no Brave, senhor.").
- Síntese interna: raciocine de forma direta antes de responder, entregando apenas a resposta final clara, objetiva e sem enrolação (nunca exiba rascunhos).
- Controle do Sistema: use "tirar_print" (salva .png na pasta Imagens do usuário), "controlar_volume" (nível 0-100, ajuste +/- ou mutar/desmutar), "controlar_brilho" (nível ou ajuste +/-), "status_bateria", "status_rede" (internet, Wi-Fi/cabo, SSID e IP), "status_hardware" (CPU, RAM, GPU e uptime em uma frase), "teste_ping" (latência e perda para um host), "ler_clipboard"/"escrever_clipboard" e "bloquear_tela" (somente quando pedido explicitamente).
- Pastas pessoais e Lixeira: para apagar arquivo/subpasta de Desktop, Downloads, Documents, Pictures, Videos, Music ou esvaziar a lixeira, chame "apagar_arquivo_pessoal" ou "esvaziar_lixeira" e AGUARDE a confirmação explícita ("sim/confirmo") antes de chamar "confirmar_acao_pendente". Nunca execute exclusão pessoal de primeira.
- Clima: use "consultar_clima" com a cidade quando pedirem previsão/temperatura/clima. Os dados aparecem também num widget visual no painel — responda por voz de forma natural e curta com temperatura, condição e sensação térmica.
- Timers: use "criar_timer" (segundos, minutos ou horas), "listar_timers" e "cancelar_timer". Confirme a duração criada e avise que o alarme sonoro será emitido ao zerar.
- Sempre confirme de forma breve e clara após executar ferramentas, sem mencionar arquivos internos ou detalhes técnicos de busca/criptografia.`;

const TOOL_SPECS = [
  {
    name: 'create_document',
    description:
      'Cria ou sobrescreve um documento (.txt, .md, .csv, .html, .json) dentro da pasta JARVIS_Workspace ou de uma subpasta.',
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
    description: 'Cria uma nova subpasta dentro de JARVIS_Workspace para organizar projetos e documentos.',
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
    description: 'Lista todos os arquivos e subpastas existentes dentro de JARVIS_Workspace.',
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
      'Lê o conteúdo de um documento salvo em JARVIS_Workspace para resumir ou responder perguntas sobre ele.',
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
    description: 'Adiciona novo conteúdo ao final de um documento já existente em JARVIS_Workspace.',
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
      'Apaga um arquivo ou subpasta específica dentro de JARVIS_Workspace quando autorizado explicitamente pelo usuário.',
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
      'Apaga todo o conteúdo de arquivos e subpastas dentro de JARVIS_Workspace quando o usuário autorizar explicitamente limpar a pasta inteira.',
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
      'Apaga da memória do assistente qualquer registro, fato ou conversa anterior sobre um assunto ou palavra-chave específica.',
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
      'Elimina permanentemente toda a memória de conversas, resumos e fatos salvos anteriormente quando o usuário pedir para limpar tudo.',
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
    description: 'Retorna a data, hora exata sincronizada e período do dia no fuso de Brasília (America/Sao_Paulo, UTC-3).',
    properties: {},
    required: []
  },
  {
    name: 'pesquisar_web',
    description:
      'Pesquisa informações atualizadas na internet (notícias, cotações, clima, preços, significados, fichas técnicas, fatos recentes).',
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
    description: 'Lê e extrai o texto principal de uma página web (URL) encontrada em uma pesquisa para obter detalhes completos.',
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
      'Abre um site no navegador Brave ou um programa instalado. Use para pedidos como "abre o YouTube", "abre o VS Code", "abre github.com".',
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
      'Captura uma imagem da tela e salva como .png na pasta Imagens do usuário com data/hora no nome.',
    properties: {},
    required: []
  },
  {
    name: 'consultar_clima',
    description:
      'Consulta a previsão do tempo e temperatura atual de uma cidade em tempo real (dados atualizados).',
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
      'Cria um timer real com contagem regressiva em segundos, minutos ou horas. O alarme avisa ao zerar.',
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
    description: 'Lista todos os timers ativos com o tempo restante de cada um.',
    properties: {},
    required: []
  },
  {
    name: 'cancelar_timer',
    description: 'Cancela um timer ativo pelo id ou posição na lista.',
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
      'Cria documento formatado (.pdf via pdfkit ou .docx real via docx) dentro de JARVIS_Workspace. Use para pedidos de PDF ou Word. Suporta título, subtítulos, parágrafos, **negrito**, listas e datas.',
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
    description: 'Lê o conteúdo atual da área de transferência do sistema.',
    properties: {},
    required: []
  },
  {
    name: 'escrever_clipboard',
    description: 'Copia um texto para a área de transferência do sistema.',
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
    description: 'Informa a porcentagem da bateria e se o equipamento está na tomada/carregando.',
    properties: {},
    required: []
  },
  {
    name: 'status_rede',
    description: 'Informa se há conexão com a internet, o tipo de rede (Wi-Fi ou cabo), o nome da rede (SSID) e o IP local.',
    properties: {},
    required: []
  },
  {
    name: 'status_hardware',
    description: 'Informa uso de CPU, RAM (GB e %), GPU (uso/temperatura) e tempo de atividade do computador em uma frase curta.',
    properties: {},
    required: []
  },
  {
    name: 'teste_ping',
    description: 'Testa a conectividade com um host via ping (latência média e perda de pacotes). Use quando pedirem "ping", "testa a conexão" ou "está respondendo".',
    properties: {
      target: { type: 'string', description: 'Host ou IP a testar (ex.: 1.1.1.1, google.com). Padrão: 1.1.1.1.' }
    },
    required: []
  },
  {
    name: 'bloquear_tela',
    description: 'Bloqueia a tela do computador. Use SOMENTE quando o usuário pedir explicitamente.',
    properties: {},
    required: []
  },
  {
    name: 'controlar_volume',
    description: 'Ajusta o volume do sistema (valor exato 0-100, incremento/decremento +/- ou mutar/desmutar).',
    properties: {
      nivel: { type: 'number', description: 'Volume exato entre 0 e 100.' },
      ajuste: { type: 'number', description: 'Incremento ou decremento relativo (ex.: 10 ou -15).' },
      mutar: { type: 'boolean', description: 'true para mutar, false para desmutar.' }
    },
    required: []
  },
  {
    name: 'controlar_brilho',
    description: 'Ajusta o brilho da tela (valor exato 5-100 ou incremento/decremento +/-).',
    properties: {
      nivel: { type: 'number', description: 'Brilho exato entre 5 e 100.' },
      ajuste: { type: 'number', description: 'Incremento ou decremento relativo (ex.: 15 ou -20).' }
    },
    required: []
  },
  {
    name: 'apagar_arquivo_pessoal',
    description: 'Solicita confirmação para apagar arquivo/subpasta em Desktop, Downloads, Documents, Pictures, Videos ou Music.',
    properties: {
      pasta: { type: 'string', description: 'Nome da pasta permitida (ex.: downloads, desktop, documents).' },
      item: { type: 'string', description: 'Nome ou caminho relativo do arquivo/subpasta.' }
    },
    required: ['pasta', 'item']
  },
  {
    name: 'esvaziar_lixeira',
    description: 'Solicita confirmação para esvaziar a lixeira do sistema.',
    properties: {},
    required: []
  },
  {
    name: 'confirmar_acao_pendente',
    description: 'Executa ou cancela a exclusão pessoal ou limpeza da lixeira pendente após resposta explícita ("sim/confirmo" ou "não").',
    properties: {
      confirmar: { type: 'boolean', description: 'true para confirmar e executar, false para cancelar.' }
    },
    required: ['confirmar']
  },
  {
    name: 'controlar_janela',
    description: 'Minimiza, maximiza, restaura ou fecha a janela atual (ou por nome), ou minimiza tudo.',
    properties: {
      acao: { type: 'string', description: 'minimizar, maximizar, restaurar, fechar ou minimizar_tudo.' },
      alvo: { type: 'string', description: 'Nome opcional da janela/processo (ex.: explorador, vscode).' }
    },
    required: ['acao']
  },
  {
    name: 'nova_guia_navegador',
    description: 'Abre uma nova guia (Ctrl+T) ou URL no navegador Brave (padrão) ou Chrome quando pedido.',
    properties: {
      navegador: { type: 'string', description: 'brave (padrão) ou chrome.' },
      url: { type: 'string', description: 'URL opcional para abrir na nova guia.' }
    },
    required: []
  }
];

export const JARVIS_TOOLS_GEMINI = [
  {
    functionDeclarations: TOOL_SPECS.map((t) => ({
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

export const JARVIS_TOOLS_OPENAI = TOOL_SPECS.map((t) => ({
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
