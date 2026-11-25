// entrenar.mjs - Entrenador autónomo 24/7 para Nexus Mini (Node 20+ sin dependencias)

const FIREBASE_URL = (process.env.FIREBASE_URL || '').trim().replace(/\/+$/, '');
const ROOM_ID = (process.env.ROOM_ID || '').trim();

function limpiarClaves(raw) {
  if (!raw) return [];
  const vistas = new Set();
  return raw
    .split(/[\n,;]+/)
    .map(k => k.trim().replace(/^["']|["']$/g, ''))
    .filter(k => {
      if (!k || k.length < 15) return false;
      const lower = k.toLowerCase();
      if (vistas.has(lower)) return false;
      vistas.add(lower);
      return true;
    });
}

const GROQ_KEYS = limpiarClaves(process.env.GROQ_KEYS);
const GOOGLE_KEYS = limpiarClaves(process.env.GOOGLE_KEYS);

const TEMAS = [
  'ciencia, física y astronomía explicada claro',
  'programación en JavaScript, Python, HTML y lógica',
  'historia universal, geografía y cultura general',
  'matemática aplicada, acertijos lógicos y razonamiento',
  'biología, cuerpo humano, salud y naturaleza',
  'tecnología, inteligencia artificial y ciberseguridad',
  'conversación cotidiana, saludos naturales y expresiones en español',
  'lengua española, definiciones precisas y sinónimos útiles',
  'curiosidades del mundo, inventos y cómo funcionan las cosas',
  'deportes, música, cine y cultura popular'
];

function extraerJsonArray(texto) {
  if (!texto) return [];
  const limpio = texto.replace(/```json/gi, '').replace(/```/g, '').trim();
  const inicio = limpio.indexOf('[');
  const fin = limpio.lastIndexOf(']');
  if (inicio === -1 || fin === -1 || fin <= inicio) return [];
  try {
    const arr = JSON.parse(limpio.slice(inicio, fin + 1));
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(item => item && typeof item.q === 'string' && typeof item.a === 'string')
      .map(item => ({
        q: item.q.trim(),
        a: item.a.trim()
      }))
      .filter(item => item.q.length >= 4 && item.a.length >= 4 && item.a.length <= 600);
  } catch {
    return [];
  }
}

function construirPrompt(tema) {
  return `Generá exactamente 12 pares de pregunta y respuesta en español rioplatense/neutro claro sobre: "${tema}".
Reglas estrictas:
- Devolvé ÚNICAMENTE un array JSON válido con este formato exacto: [{"q":"pregunta","a":"respuesta"}]
- Sin texto antes ni después del JSON.
- Preguntas variadas (qué es, cómo funciona, por qué, ejemplos, saludos o datos puntuales).
- Respuestas directas, útiles, naturales y bien redactadas (entre 1 y 3 oraciones).`;
}

async function consultarGroq(apiKey, tema) {
  const modelos = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
  for (const model of modelos) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: construirPrompt(tema) }],
          temperature: 0.75,
          max_tokens: 1800
        })
      });
      if (!res.ok) continue;
      const data = await res.json();
      const contenido = data?.choices?.[0]?.message?.content || '';
      const pares = extraerJsonArray(contenido);
      if (pares.length > 0) return pares;
    } catch {
      // Intenta el siguiente modelo
    }
  }
  return [];
}

async function consultarGoogle(apiKey, tema) {
  const modelos = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  const esVertexExpress = apiKey.startsWith('AQ.');

  for (const model of modelos) {
    try {
      const url = esVertexExpress
        ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`
        : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: construirPrompt(tema) }] }],
          generationConfig: { temperature: 0.75, maxOutputTokens: 1800 }
        })
      });
      if (!res.ok) continue;
      const data = await res.json();
      const contenido = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const pares = extraerJsonArray(contenido);
      if (pares.length > 0) return pares;
    } catch {
      // Intenta el siguiente modelo
    }
  }
  return [];
}

async function main() {
  if (!FIREBASE_URL || !ROOM_ID) {
    console.error('Faltan FIREBASE_URL o ROOM_ID en los Secrets.');
    process.exit(1);
  }

  console.log(`Iniciando tanda de entrenamiento para sala: ${ROOM_ID}`);
  console.log(`Claves disponibles -> Groq: ${GROQ_KEYS.length} | Google: ${GOOGLE_KEYS.length}`);

  const todosLosPares = [];
  const preguntasVistas = new Set();

  const agregarSinDuplicar = (lista) => {
    for (const item of lista) {
      const norm = item.q.toLowerCase().replace(/[¿?¡!.,]/g, '').trim();
      if (!preguntasVistas.has(norm)) {
        preguntasVistas.add(norm);
        todosLosPares.push(item);
      }
    }
  };

  const temasMezclados = [...TEMAS].sort(() => Math.random() - 0.5);
  let idxTema = 0;

  // Ejecutar 1 ronda con hasta 4 claves de Groq
  for (const key of GROQ_KEYS.slice(0, 4)) {
    const tema = temasMezclados[idxTema++ % temasMezclados.length];
    const pares = await consultarGroq(key, tema);
    console.log(`[Groq] Tema "${tema.slice(0, 25)}..." -> +${pares.length} pares`);
    agregarSinDuplicar(pares);
  }

  // Ejecutar 1 ronda con hasta 4 claves de Google
  for (const key of GOOGLE_KEYS.slice(0, 4)) {
    const tema = temasMezclados[idxTema++ % temasMezclados.length];
    const pares = await consultarGoogle(key, tema);
    console.log(`[Google] Tema "${tema.slice(0, 25)}..." -> +${pares.length} pares`);
    agregarSinDuplicar(pares);
  }

  if (todosLosPares.length === 0) {
    console.log('No se generaron pares nuevos en esta ejecución (posible límite temporal de API).');
    return;
  }

  const lotePayload = {
    t: Date.now(),
    origen: 'github-actions',
    cantidad: todosLosPares.length,
    items: todosLosPares
  };

  const urlLotes = `${FIREBASE_URL}/nexus_mini/${encodeURIComponent(ROOM_ID)}/nube_lotes.json`;
  const resPost = await fetch(urlLotes, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(lotePayload)
  });

  if (!resPost.ok) {
    const errText = await resPost.text();
    console.error('Error guardando lote en Firebase:', resPost.status, errText);
    process.exit(1);
  }

  const postResult = await resPost.json();
  console.log(`Éxito: Lote ${postResult.name} guardado con ${todosLosPares.length} conocimientos nuevos.`);
}

main();
