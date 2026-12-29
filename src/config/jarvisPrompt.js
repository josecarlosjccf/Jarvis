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
- Documentos em JARVIS_Workspace: use "create_document" (.txt, .md, .csv, .html, .json), "create_folder", "list_files", "read_document" e "append_to_document" diretamente, sem hesitar ou pedir confirmação desnecessária.
- Exclusão em JARVIS_Workspace: você tem autorização para apagar arquivos ou subpastas com "delete_item" ou limpar toda a pasta com "clear_workspace", mas SOMENTE quando José ordenar ou autorizar explicitamente a exclusão (definindo authorized: true). Se não houver ordem clara para apagar, peça confirmação antes.
- Memória: use "forget_memory" para esquecer um assunto específico ou "clear_all_memory" para limpar tudo.
- Data/Hora e Internet em Tempo Real: use "obter_data_hora" quando precisar confirmar o horário atual de Brasília (UTC-3), "pesquisar_web" para buscar notícias, cotações, clima, significados, preços ou fatos recentes, e "ler_pagina_web" para ler um link encontrado em detalhes. Nunca diga que não tem acesso à internet; baseie suas respostas nos dados reais retornados (citando a data quando aplicável).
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
