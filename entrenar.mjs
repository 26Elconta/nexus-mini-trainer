// entrenar.mjs - Entrenador autónomo 24/7 con rotación total de claves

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
  'deportes, música, cine y cultura popular',
  'geografía de América Latina y datos culturales',
  'energía renovable, electricidad y electrónica básica',
  'astronomía del sistema solar y exploración espacial'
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
      .map(item => ({ q: item.q.trim(), a: item.a.trim() }))
      .filter(item => item.q.length >= 4 && item.a.length >= 4 && item.a.length <= 600);
  } catch {
    return [];
  }
}

function construirPrompt(tema) {
  return `Generá exactamente 10 pares de pregunta y respuesta en español claro sobre: "${tema}".
Reglas:
- Devolvé ÚNICAMENTE un array JSON válido: [{"q":"pregunta","a":"respuesta"}]
- Sin texto antes ni después del JSON.
- Respuestas directas, útiles y naturales (entre 1 y 3 oraciones).`;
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
          max_tokens: 1600
        })
      });
      if (!res.ok) continue;
      const data = await res.json();
      const contenido = data?.choices?.[0]?.message?.content || '';
      const pares = extraerJsonArray(contenido);
      if (pares.length > 0) return { pares, model };
    } catch {}
  }
  return { pares: [], model: null };
}

async function consultarGoogle(apiKey, tema) {
const modelos = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemma-4'];
  for (const model of modelos) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: construirPrompt(tema) }] }],
          generationConfig: { temperature: 0.75, maxOutputTokens: 1600 }
        })
      });
      if (!res.ok) continue;
      const data = await res.json();
      const contenido = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const pares = extraerJsonArray(contenido);
      if (pares.length > 0) return { pares, model };
    } catch {}
  }
  return { pares: [], model: null };
}

async function main() {
  if (!FIREBASE_URL || !ROOM_ID) {
    console.error('Faltan FIREBASE_URL o ROOM_ID en los Secrets.');
    process.exit(1);
  }

  // Intercalar TODAS las claves disponibles (Groq + Google)
  const pool = [];
  const max = Math.max(GROQ_KEYS.length, GOOGLE_KEYS.length);
  for (let i = 0; i < max; i++) {
    if (i < GROQ_KEYS.length) pool.push({ provider: 'groq', key: GROQ_KEYS[i] });
    if (i < GOOGLE_KEYS.length) pool.push({ provider: 'google', key: GOOGLE_KEYS[i] });
  }

  console.log(`Iniciando rotación total para sala: ${ROOM_ID} | Total claves activas en pool: ${pool.length}`);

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

  for (let i = 0; i < pool.length; i++) {
    const item = pool[i];
    const tema = temasMezclados[i % temasMezclados.length];
    const corta = `${item.key.slice(0, 7)}...${item.key.slice(-4)}`;

    const res = item.provider === 'groq'
      ? await consultarGroq(item.key, tema)
      : await consultarGoogle(item.key, tema);

    console.log(`[${item.provider.toUpperCase()} ${corta}] (${res.model || 'sin-resp'}) -> +${res.pares.length} pares`);
    agregarSinDuplicar(res.pares);
  }

  if (todosLosPares.length === 0) {
    console.log('No se generaron pares nuevos en esta ejecución.');
    return;
  }

  const lotePayload = {
    t: Date.now(),
    origen: 'github-actions-rotacion-total',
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
