function normalizarNombreLote(nombreOriginal) {
  return nombreOriginal
    .replace(/^\s*potrero\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parsearHectareas(descripcion) {
  const match = (descripcion || "").match(/([\d.,]+)\s*ha/i);
  if (!match) return null;
  return parseFloat(match[1].replace(",", "."));
}

function parsearCoordenadas(texto) {
  return texto
    .trim()
    .split(/\s+/)
    .map((punto) => {
      const [lon, lat] = punto.split(",").map(Number);
      return [lat, lon];
    });
}

// El mapa de lotes (KML) vive en Firestore, en el documento config/mapa (campo "kml"), detrás del
// login: así no queda como archivo público en el sitio. En el celular se guarda una copia
// (localStorage) para abrir al instante y usar la app sin señal. Si no hay ninguna de las dos,
// se prueba el archivo lotes.kml (así funcionaba antes, y sirve para la plantilla de ejemplo).
const CLAVE_MAPA_LOCAL = "mapaLotesKml";

function leerMapaLocal() {
  try {
    return localStorage.getItem(CLAVE_MAPA_LOCAL);
  } catch (e) {
    return null;
  }
}

async function leerMapaDeFirestore() {
  const doc = await db.collection("config").doc("mapa").get();
  const kml = doc.exists ? doc.data().kml : null;
  if (kml) {
    try {
      localStorage.setItem(CLAVE_MAPA_LOCAL, kml);
    } catch (e) {
      // sin espacio o almacenamiento bloqueado: no pasa nada, la próxima vez se vuelve a leer de Firestore
    }
  }
  return kml || null;
}

async function obtenerTextoMapa(url) {
  const local = leerMapaLocal();
  if (local) {
    // Se abre ya con la copia del celular y se actualiza en segundo plano para la próxima vez.
    leerMapaDeFirestore().catch(() => {});
    return local;
  }
  try {
    const kml = await leerMapaDeFirestore();
    if (kml) return kml;
  } catch (e) {
    // sin conexión o sin permiso: se sigue con el archivo
  }
  const resp = await fetch(url);
  if (!resp.ok) throw new Error("No se encontró el mapa de lotes");
  return resp.text();
}

async function cargarLotes(url = "lotes.kml") {
  const texto = await obtenerTextoMapa(url);
  const xml = new DOMParser().parseFromString(texto, "text/xml");

  const lotes = [];
  const folders = xml.querySelectorAll("Folder > Folder");

  folders.forEach((folder) => {
    const ambienteNombre = folder.querySelector(":scope > name")?.textContent.trim() || "";
    const ambiente = /pastur/i.test(ambienteNombre) ? "Pastura" : /prof/i.test(ambienteNombre) ? "Profundo" : "Superficial";

    folder.querySelectorAll(":scope > Placemark").forEach((placemark) => {
      const nombreOriginal = placemark.querySelector("name")?.textContent.trim() || "";
      const descripcion = placemark.querySelector("description")?.textContent.trim() || "";
      const coordsTexto = placemark.querySelector("coordinates")?.textContent || "";
      if (!coordsTexto.trim()) return;

      lotes.push({
        nombreOriginal,
        nombre: normalizarNombreLote(nombreOriginal),
        ambiente,
        hectareas: parsearHectareas(descripcion),
        poligono: parsearCoordenadas(coordsTexto),
      });
    });
  });

  const totalesPorNombre = {};
  lotes.forEach((l) => {
    if (l.hectareas != null) {
      totalesPorNombre[l.nombre] = (totalesPorNombre[l.nombre] || 0) + l.hectareas;
    }
  });
  lotes.forEach((l) => {
    l.hectareasTotales = totalesPorNombre[l.nombre] ?? null;
  });

  return lotes;
}

function puntoEnPoligono(lat, lon, poligono) {
  let dentro = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const [latI, lonI] = poligono[i];
    const [latJ, lonJ] = poligono[j];
    const cruza =
      latI > lat !== latJ > lat &&
      lon < ((lonJ - lonI) * (lat - latI)) / (latJ - latI) + lonI;
    if (cruza) dentro = !dentro;
  }
  return dentro;
}

function buscarLotePorUbicacion(lat, lon, lotes) {
  return lotes.find((l) => puntoEnPoligono(lat, lon, l.poligono)) || null;
}
