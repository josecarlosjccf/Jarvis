/**
 * Especificações das tools do J.A.R.V.I.S. (Gemini function declarations e
 * formato OpenAI-compatible). Extraído de jarvisPrompt.js.
 *
 * AS SPECS FICAM EM src/config/toolSpecs/ (coreSpecs.js + systemSpecs.js)
 * para manter cada arquivo enxuto. Este arquivo apenas concatena, deduplica
 * e converte para os formatos Gemini/OpenAI.
 *
 * ATENÇÃO: nunca declarar o mesmo `name` duas vezes — o Gemini Live rejeita
 * o setup inteiro ("Duplicate function declaration") e cai para outro modelo.
 */
import { CORE_TOOL_SPECS } from './toolSpecs/coreSpecs.js';
import { SYSTEM_TOOL_SPECS } from './toolSpecs/systemSpecs.js';

const TOOL_SPECS = [...CORE_TOOL_SPECS, ...SYSTEM_TOOL_SPECS];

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
