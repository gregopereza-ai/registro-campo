const CAMPOS_CATEGORIA = {
  malezas: ["fecha", "lote", "cultivo", "temporada", "malezas", "insectos", "enfermedades", "observaciones", "rendimientoEstimado", "coberturaVerde"],
  pulverizacion: ["fecha", "lote", "cultivo", "temporada", "momento", "hectareasReales", "observaciones", "contratista", "tarifaUsdHa"],
  siembra: ["fecha", "lote", "cultivo", "temporada", "variedad", "hectareas", "origen", "pg", "dosisKgHa", "pmg", "semillasPorMetro", "distanciaCm", "semillasHaBruto", "semillasHaViables", "contratista", "tarifaUsdHa"],
  emergencia: ["fecha", "lote", "cultivo", "temporada", "variedad", "plantasM2", "coeficienteLogro"],
  cosecha: ["fecha", "lote", "cultivo", "temporada", "fechaFloracion", "variedad", "hectareas", "rendimientoKgHa", "humedad", "contratista", "tarifaUsdHa"],
  laboreo: ["fecha", "lote", "cultivo", "temporada", "tipoLaboreo", "hectareas", "contratista", "observaciones", "tarifaUsdHa"],
};

const ETIQUETAS_CAMPO = {
  fecha: "Fecha", lote: "Lote", cultivo: "Cultivo", temporada: "Temporada",
  malezas: "Malezas", insectos: "Insectos", enfermedades: "Enfermedades",
  momento: "Momento", observaciones: "Observaciones",
  variedad: "Variedad/Híbrido", hectareas: "Hectáreas", origen: "Origen", pg: "PG (%)",
  dosisKgHa: "Dosis (kg/ha)", pmg: "PMG (g)", semillasPorMetro: "Semillas/metro", distanciaCm: "Distancia (cm)",
  semillasHaBruto: "Semillas/ha (bruto)", semillasHaViables: "Semillas/ha (viables)",
  plantasM2: "Plantas/m²", coeficienteLogro: "Coeficiente de logro (%)",
  fechaFloracion: "Fecha floración", rendimientoKgHa: "Rendimiento (kg/ha)", humedad: "Humedad (%)",
  contratista: "Contratista", tipoLaboreo: "Tipo de laboreo", rendimientoEstimado: "Rendimiento estimado (kg/ha)",
  hectareasReales: "Hectáreas pulverizadas (real)",
  tarifaUsdHa: "Tarifa (USD/ha)",
  coberturaVerde: "Cobertura verde (%)",
};

const NOMBRES_CATEGORIA = {
  malezas: "Monitoreo", pulverizacion: "Pulverización", siembra: "Siembra",
  emergencia: "Emergencia", cosecha: "Floración/Cosecha", laboreo: "Laboreo",
};

let loteActual = null;

// --- Campaña activa por lote: sincronizada en vivo con Firestore ---
let campanasLoteCache = {};
let unsubscribeCampanas = null;

// Los nombres de lote pueden traer "/" (ej. "33/34 A1"), y Firestore no permite
// "/" dentro de un id de documento (lo interpreta como separador de ruta).
// Por eso el id de documento va saneado, pero el nombre real del lote se guarda
// siempre como campo "lote" adentro del doc, y el cache se arma a partir de ese
// campo (con doc.id como respaldo para docs viejos que no lo tenían).
function idDocLote(lote) {
  return lote.replace(/\//g, "__");
}

function iniciarListenerCampanas() {
  if (unsubscribeCampanas) return;
  unsubscribeCampanas = db.collection("campanasLote").onSnapshot(
    (snapshot) => {
      const nuevoMapa = {};
      snapshot.forEach((doc) => {
        const datos = doc.data();
        nuevoMapa[datos.lote || doc.id] = datos;
      });
      campanasLoteCache = nuevoMapa;
      onCampanasActualizadas();
    },
    () => mostrarToast("No se pudo sincronizar las campañas con la nube")
  );
}

function onCampanasActualizadas() {
  if (typeof renderPanelAvanceGeneral === "function") renderPanelAvanceGeneral();
  if (typeof renderPlanesAtrasados === "function") renderPlanesAtrasados();
  if (document.getElementById("tab-planificaciones").classList.contains("active") && typeof renderPlanificaciones === "function") {
    renderPlanificaciones();
  }
  if (!loteActual || !document.getElementById("tab-ficha").classList.contains("active")) return;
  actualizarEtiquetaCampana();
  actualizarMetaFicha();
  renderTimeline();
}

function campanaActivaDe(lote) {
  // Un doc puede existir solo por tener hectareasOficiales cargadas, sin campaña asignada
  // todavía (cultivo/temporada) — en ese caso no cuenta como "campaña activa".
  const campana = campanasLoteCache[lote];
  return campana && campana.cultivo ? campana : null;
}

// Hectáreas "oficiales" cargadas a mano por el usuario para este lote (su planilla),
// que reemplazan a las hectáreas calculadas del polígono del mapa en toda la app.
function hectareasOficialesDe(lote) {
  const campana = campanasLoteCache[lote];
  const valor = campana && campana.hectareasOficiales;
  return valor != null && valor !== "" ? parseFloat(valor) : null;
}

function hectareasDeLote(lote, loteInfo) {
  const oficial = hectareasOficialesDe(lote);
  if (oficial != null) return oficial;
  return loteInfo && loteInfo.hectareasTotales != null ? loteInfo.hectareasTotales : null;
}

function agregarFilaProducto(valores = {}, cont = document.getElementById("productos-lista")) {
  const fila = document.createElement("div");
  fila.className = "producto-fila";
  fila.innerHTML = `
    <div class="autocomplete-wrap">
      <input type="text" class="producto-nombre" placeholder="Producto (ej: Glifosato)" value="${(valores.nombre || "").replace(/"/g, "&quot;")}" autocomplete="off">
      <div class="autocomplete-lista" hidden></div>
    </div>
    <input type="number" class="producto-dosis" placeholder="Dosis" step="0.01" value="${valores.dosis || ""}">
    <select class="producto-unidad">
      <option value="lt" ${valores.unidad === "lt" ? "selected" : ""}>lt</option>
      <option value="kg" ${valores.unidad === "kg" ? "selected" : ""}>kg</option>
      <option value="cc" ${valores.unidad === "cc" ? "selected" : ""}>cc</option>
      <option value="gr" ${valores.unidad === "gr" ? "selected" : ""}>gr</option>
    </select>
    <button type="button" class="btn-quitar-producto">✕</button>
  `;
  cont.appendChild(fila);
}

document.getElementById("btn-agregar-producto").addEventListener("click", () => agregarFilaProducto());

// --- Catálogo de insumos: autocompletar con lo ya usado antes (sin colección aparte) ---
function nombresUsados(campo) {
  const nombres = new Set();
  cargarRegistros().forEach((r) => {
    if (campo === "productos" && r.tipo === "pulverizacion") {
      (r.productos || []).forEach((p) => { if (p.nombre) nombres.add(p.nombre); });
    }
    if (campo === "fertilizantes" && r.tipo === "siembra") {
      (r.fertilizantes || []).forEach((f) => { if (f.nombre) nombres.add(f.nombre); });
    }
    if (campo === "contratistas" && r.contratista) {
      nombres.add(r.contratista);
    }
    if (campo === "tiposLaboreo" && r.tipo === "laboreo" && r.tipoLaboreo) {
      nombres.add(r.tipoLaboreo);
    }
    if (campo === "variedades" && r.tipo === "siembra" && r.variedad) {
      nombres.add(r.variedad);
    }
  });
  return [...nombres].sort((a, b) => a.localeCompare(b));
}

function unidadUsadaPara(nombreProducto) {
  const regs = cargarRegistros()
    .filter((r) => r.tipo === "pulverizacion")
    .sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));
  for (const r of regs) {
    const p = (r.productos || []).find((p) => p.nombre === nombreProducto);
    if (p) return p.unidad;
  }
  return null;
}

function mostrarAutocompletar(input, opciones) {
  const lista = input.closest(".autocomplete-wrap").querySelector(".autocomplete-lista");
  const texto = input.value.trim().toLowerCase();
  if (!texto) {
    lista.innerHTML = "";
    lista.hidden = true;
    return;
  }
  const coincidencias = opciones
    .filter((o) => o.toLowerCase().includes(texto) && o.toLowerCase() !== texto)
    .slice(0, 6);
  if (!coincidencias.length) {
    lista.innerHTML = "";
    lista.hidden = true;
    return;
  }
  lista.innerHTML = coincidencias.map((o) => `<div class="autocomplete-item">${escapeHtml(o)}</div>`).join("");
  lista.hidden = false;
}

function ocultarAutocompletar(input) {
  input.closest(".autocomplete-wrap").querySelector(".autocomplete-lista").hidden = true;
}

document.getElementById("productos-lista").addEventListener("input", (e) => {
  if (!e.target.classList.contains("producto-nombre")) return;
  mostrarAutocompletar(e.target, nombresUsados("productos"));
});

document.getElementById("productos-lista").addEventListener("focusout", (e) => {
  if (!e.target.classList.contains("producto-nombre")) return;
  setTimeout(() => ocultarAutocompletar(e.target), 150);
});

document.getElementById("productos-lista").addEventListener("click", (e) => {
  const btn = e.target.closest(".btn-quitar-producto");
  if (!btn) return;
  btn.closest(".producto-fila").remove();
});

// --- Autocompletar: un solo listener global para cualquier sugerencia (filas dinámicas o campos simples) ---
document.addEventListener("click", (e) => {
  const sugerencia = e.target.closest(".autocomplete-item");
  if (!sugerencia) return;
  const input = sugerencia.closest(".autocomplete-wrap").querySelector("input");
  if (!input) return;
  input.value = sugerencia.textContent;
  ocultarAutocompletar(input);
  if (input.classList.contains("producto-nombre")) {
    const unidad = unidadUsadaPara(sugerencia.textContent);
    const selectUnidad = input.closest(".producto-fila").querySelector(".producto-unidad");
    if (unidad && selectUnidad) selectUnidad.value = unidad;
  }
});

// --- Autocompletar en un campo de texto simple (no repetible), ej. Contratista o Tipo de laboreo ---
function iniciarAutocompletarCampo(inputId, obtenerOpciones) {
  const input = document.getElementById(inputId);
  if (!input) return;
  input.addEventListener("input", () => mostrarAutocompletar(input, obtenerOpciones()));
  input.addEventListener("focusout", () => setTimeout(() => ocultarAutocompletar(input), 150));
}

iniciarAutocompletarCampo("pulverizacion-contratista", () => nombresUsados("contratistas"));
iniciarAutocompletarCampo("siembra-contratista", () => nombresUsados("contratistas"));
iniciarAutocompletarCampo("cosecha-contratista", () => nombresUsados("contratistas"));
iniciarAutocompletarCampo("laboreo-contratista", () => nombresUsados("contratistas"));
iniciarAutocompletarCampo("laboreo-tipo", () => nombresUsados("tiposLaboreo"));
iniciarAutocompletarCampo("cosecha-variedad", () => nombresUsados("variedades"));

function agregarFilaFertilizante(valores = {}) {
  const cont = document.getElementById("fertilizantes-lista");
  const fila = document.createElement("div");
  fila.className = "producto-fila";
  fila.innerHTML = `
    <div class="autocomplete-wrap">
      <input type="text" class="fertilizante-nombre" placeholder="Fertilizante (ej: Urea)" value="${(valores.nombre || "").replace(/"/g, "&quot;")}" autocomplete="off">
      <div class="autocomplete-lista" hidden></div>
    </div>
    <input type="number" class="fertilizante-dosis" placeholder="Kg/ha" step="0.1" value="${valores.dosis || ""}">
    <button type="button" class="btn-quitar-producto">✕</button>
  `;
  cont.appendChild(fila);
}

document.getElementById("btn-agregar-fertilizante").addEventListener("click", () => agregarFilaFertilizante());

document.getElementById("fertilizantes-lista").addEventListener("input", (e) => {
  if (!e.target.classList.contains("fertilizante-nombre")) return;
  mostrarAutocompletar(e.target, nombresUsados("fertilizantes"));
});

document.getElementById("fertilizantes-lista").addEventListener("focusout", (e) => {
  if (!e.target.classList.contains("fertilizante-nombre")) return;
  setTimeout(() => ocultarAutocompletar(e.target), 150);
});

document.getElementById("fertilizantes-lista").addEventListener("click", (e) => {
  const btn = e.target.closest(".btn-quitar-producto");
  if (!btn) return;
  btn.closest(".producto-fila").remove();
});

// --- Fotos de Monitoreo (hasta 5): se comprimen en el celular antes de guardarlas ---
const MAX_FOTOS = 5;
// El registro entero tiene que entrar en un documento de la nube (tope 1 MB), así que las fotos se
// reparten ese lugar: con 1 o 2 quedan como siempre, con 3 a 5 se achican un poco al guardar.
const ESPACIO_FOTOS = 900000;
const MAXIMO_POR_FOTO = 400000;
let fotosActuales = []; // dataURLs listas para guardar
let indiceCobertura = null; // cuál de las fotos se usa para la cobertura verde (o null)
let versionCobertura = 0; // para descartar un cálculo que quedó viejo
let tandaFotos = 0; // para descartar fotos que terminan de prepararse cuando ya se cambió de formulario
let fotosPreparandose = 0;

// La primera foto sigue en "foto" (como siempre) y las demás van en "fotosExtra".
function fotosDeRegistro(registro) {
  return [registro.foto, ...(registro.fotosExtra || [])].filter(Boolean);
}

function indiceCoberturaDe(registro) {
  if (registro.coberturaVerde === undefined || registro.coberturaVerde === "") return null;
  return Number(registro.coberturaFoto) || 0;
}

// Primera fecha de conteo de Emergencia cargada para esta campaña — antes de esa fecha el
// cultivo todavía no emergió, así que no tiene sentido medir cobertura verde de una foto.
function fechaEmergenciaDe(lote, cultivo, temporada) {
  const registros = cargarRegistros()
    .filter((r) => r.tipo === "emergencia" && r.lote === lote && r.cultivo === cultivo && r.temporada === temporada && r.fecha)
    .sort((a, b) => (a.fecha || "").localeCompare(b.fecha || ""));
  return registros[0] ? registros[0].fecha : null;
}

// Estima el % de cobertura verde de una foto: por cada punto de la imagen, compara cuánto verde
// tiene contra el rojo y el azul (mismo método que usa la app agrícola "Canopeo") — sirve como
// indicador de tendencia, no es una medición exacta.
function calcularCoberturaVerde(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error("No se pudo analizar la imagen"));
    img.onload = () => {
      const lado = 300; // no hace falta resolución completa para estimar el %
      let { width, height } = img;
      if (width > height && width > lado) {
        height = Math.round((height * lado) / width);
        width = lado;
      } else if (height > lado) {
        width = Math.round((width * lado) / height);
        height = lado;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      const { data } = ctx.getImageData(0, 0, width, height);
      let verdes = 0;
      let total = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        total++;
        if (g === 0) continue;
        const exG = 2 * g - r - b; // índice de exceso de verde
        if (r / g < 0.95 && b / g < 0.95 && exG > 20) verdes++;
      }
      resolve(total ? Math.round((verdes / total) * 100) : null);
    };
    img.src = dataUrl;
  });
}

// Por qué no se puede calcular la cobertura verde (texto para mostrar), o null si se puede.
function motivoSinCobertura() {
  const campana = campanaActivaDe(loteActual);
  if (!campana) return "";
  const fechaForm = document.getElementById("form-malezas").elements["fecha"].value;
  const fechaEmergencia = fechaEmergenciaDe(loteActual, campana.cultivo, campana.temporada);
  if (!fechaEmergencia) {
    return "Todavía no hay una Emergencia cargada para esta campaña — la cobertura verde se calcula recién a partir de esa fecha.";
  }
  if (!fechaForm || fechaForm < fechaEmergencia) {
    return "Este monitoreo es de antes de la emergencia — no se calcula cobertura verde.";
  }
  return null;
}

// Dibuja las miniaturas y recalcula la cobertura de la foto elegida. No se calcula sola: el usuario
// elige la foto que muestra bien el lote (una de una maleza o plaga puntual no sirve).
function actualizarFotosMonitoreo() {
  const grilla = document.getElementById("malezas-fotos");
  const estado = document.getElementById("malezas-cobertura-estado");
  const motivo = fotosActuales.length ? motivoSinCobertura() : "";
  const puedeCobertura = motivo === null;
  if (!puedeCobertura) indiceCobertura = null;

  grilla.innerHTML = fotosActuales
    .map((foto, i) => `<div class="foto-item${i === indiceCobertura ? " elegida" : ""}">
        <img src="${foto}" class="foto-mini" data-i="${i}" alt="Foto ${i + 1}">
        <button type="button" class="foto-quitar" data-i="${i}" aria-label="Quitar foto ${i + 1}">✕</button>
        ${puedeCobertura ? `<button type="button" class="foto-cobertura" data-i="${i}" aria-pressed="${i === indiceCobertura}">${i === indiceCobertura ? "✓ Cobertura" : "🌿 Cobertura"}</button>` : ""}
      </div>`)
    .join("");
  document.getElementById("malezas-foto-botones").hidden = fotosActuales.length >= MAX_FOTOS;

  const version = ++versionCobertura;
  if (!puedeCobertura) {
    estado.textContent = motivo;
    return;
  }
  if (indiceCobertura === null) {
    estado.textContent = "Para calcular la cobertura verde, tocá 🌿 en la foto que muestre bien el lote.";
    return;
  }
  estado.textContent = "Calculando cobertura verde...";
  calcularCoberturaVerde(fotosActuales[indiceCobertura])
    .then((pct) => {
      if (version !== versionCobertura) return;
      estado.textContent = pct != null ? `🌿 Cobertura verde estimada: ${pct}%` : "";
    })
    .catch(() => {
      if (version === versionCobertura) estado.textContent = "";
    });
}

// Pone en el formulario las fotos de un registro (o lo deja vacío).
function cargarFotosFormulario(fotos = [], indice = null) {
  tandaFotos++;
  fotosPreparandose = 0;
  fotosActuales = fotos.slice(0, MAX_FOTOS);
  indiceCobertura = indice !== null && fotosActuales[indice] ? indice : null;
  document.getElementById("malezas-foto-estado").textContent = "";
  actualizarFotosMonitoreo();
}

function redimensionarFoto(origen, maxLado, calidad) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error("Archivo de imagen inválido"));
    img.onload = () => {
      let { width, height } = img;
      if (width > height && width > maxLado) {
        height = Math.round((height * maxLado) / width);
        width = maxLado;
      } else if (height > maxLado) {
        width = Math.round((width * maxLado) / height);
        height = maxLado;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", calidad));
    };
    img.src = origen;
  });
}

function comprimirImagen(archivo) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onerror = () => reject(new Error("No se pudo leer la imagen"));
    lector.onload = () => redimensionarFoto(lector.result, 1000, 0.6).then(resolve, reject);
    lector.readAsDataURL(archivo);
  });
}

// Antes de guardar: si entre todas no entran en el registro, achica las que haga falta.
async function ajustarFotosParaGuardar(fotos) {
  const tope = Math.min(MAXIMO_POR_FOTO, Math.floor(ESPACIO_FOTOS / (fotos.length || 1)));
  const pasos = [[1000, 0.5], [900, 0.5], [800, 0.5], [700, 0.45], [600, 0.45], [500, 0.4], [400, 0.4]];
  const resultado = [];
  for (const foto of fotos) {
    let nueva = foto;
    for (let i = 0; i < pasos.length && nueva.length > tope; i++) {
      nueva = await redimensionarFoto(foto, pasos[i][0], pasos[i][1]);
    }
    resultado.push(nueva);
  }
  return resultado;
}

async function agregarFotos(archivos) {
  const lugar = MAX_FOTOS - fotosActuales.length - fotosPreparandose;
  if (archivos.length > lugar) mostrarToast(`Se pueden cargar hasta ${MAX_FOTOS} fotos por monitoreo`);
  const elegidos = archivos.slice(0, Math.max(0, lugar));
  if (!elegidos.length) return;
  const tanda = tandaFotos;
  const estado = document.getElementById("malezas-foto-estado");
  fotosPreparandose += elegidos.length;
  estado.textContent = elegidos.length === 1 ? "Preparando foto..." : "Preparando fotos...";
  for (const archivo of elegidos) {
    let foto = null;
    try {
      foto = await comprimirImagen(archivo);
    } catch (err) {
      mostrarToast("No se pudo procesar una foto");
    }
    if (tanda !== tandaFotos) return;
    fotosPreparandose--;
    if (foto) {
      fotosActuales.push(foto);
      actualizarFotosMonitoreo();
    }
  }
  if (!fotosPreparandose) estado.textContent = "";
}

["camara", "galeria"].forEach((origen) => {
  const input = document.getElementById(`malezas-foto-${origen}`);
  document.getElementById(`btn-foto-${origen}`).addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    const archivos = [...input.files];
    input.value = "";
    agregarFotos(archivos);
  });
});

document.getElementById("malezas-fotos").addEventListener("click", (e) => {
  const elemento = e.target.closest("[data-i]");
  if (!elemento) return;
  const i = Number(elemento.dataset.i);
  if (elemento.classList.contains("foto-quitar")) {
    fotosActuales.splice(i, 1);
    if (indiceCobertura === i) indiceCobertura = null;
    else if (indiceCobertura !== null && indiceCobertura > i) indiceCobertura--;
    actualizarFotosMonitoreo();
  } else if (elemento.classList.contains("foto-cobertura")) {
    indiceCobertura = indiceCobertura === i ? null : i;
    actualizarFotosMonitoreo();
  } else {
    abrirVisor(fotosActuales, i);
  }
});

document.getElementById("form-malezas").addEventListener("input", (e) => {
  if (e.target.name === "fecha" && fotosActuales.length) actualizarFotosMonitoreo();
});

// --- Visor de fotos a pantalla completa, con botón para volver (en iPhone no había cómo salir) ---
let visorFotos = [];
let visorIndice = 0;

function mostrarFotoVisor() {
  const visor = document.getElementById("visor-fotos");
  visor.querySelector("img").src = visorFotos[visorIndice];
  visor.querySelector(".visor-pie").hidden = visorFotos.length < 2;
  visor.querySelector(".visor-contador").textContent = `${visorIndice + 1} de ${visorFotos.length}`;
}

function cerrarVisor() {
  document.getElementById("visor-fotos").hidden = true;
  document.body.style.overflow = "";
}

function abrirVisor(fotos, indice) {
  let visor = document.getElementById("visor-fotos");
  if (!visor) {
    visor = document.createElement("div");
    visor.id = "visor-fotos";
    visor.className = "visor-fotos";
    visor.innerHTML = `<button type="button" class="visor-cerrar">✕ Volver</button>
      <div class="visor-imagen"><img alt="Foto del monitoreo"></div>
      <div class="visor-pie">
        <button type="button" class="visor-anterior" aria-label="Foto anterior">‹</button>
        <span class="visor-contador"></span>
        <button type="button" class="visor-siguiente" aria-label="Foto siguiente">›</button>
      </div>`;
    visor.addEventListener("click", (e) => {
      const paso = e.target.closest(".visor-anterior") ? -1 : e.target.closest(".visor-siguiente") ? 1 : 0;
      if (paso) {
        visorIndice = (visorIndice + paso + visorFotos.length) % visorFotos.length;
        mostrarFotoVisor();
      } else if (e.target.closest(".visor-cerrar") || e.target.classList.contains("visor-imagen")) {
        cerrarVisor();
      }
    });
    document.body.appendChild(visor);
  }
  visorFotos = fotos.slice();
  visorIndice = indice;
  visor.hidden = false;
  document.body.style.overflow = "hidden";
  mostrarFotoVisor();
}

// --- Meta del lote: nombre, ambiente, hectáreas (oficiales u obtenidas del mapa) ---
function actualizarMetaFicha() {
  const lote = lotesCache.find((l) => l.nombre === loteActual);
  const haOficial = hectareasOficialesDe(loteActual);
  document.getElementById("ficha-nombre").textContent = loteActual || "";
  document.getElementById("ficha-meta").textContent = lote
    ? `${lote.ambiente} — ${
        haOficial != null
          ? haOficial.toFixed(1) + " ha"
          : lote.hectareasTotales != null
          ? lote.hectareasTotales.toFixed(1) + " ha (del mapa)"
          : "sin datos de ha"
      }`
    : "";
  document.getElementById("hectareas-oficiales").value = haOficial != null ? haOficial : "";
  document.getElementById("hectareas-oficiales-nota").textContent =
    lote && lote.hectareasTotales != null ? `Según el mapa: ${lote.hectareasTotales.toFixed(1)} ha` : "";
  // Colapsado por defecto para evitar toques accidentales: hay que tocar "Cambiar" para editarlo.
  document.getElementById("bloque-hectareas-oficiales").hidden = true;
}

document.getElementById("btn-mostrar-hectareas-oficiales").addEventListener("click", () => {
  const bloque = document.getElementById("bloque-hectareas-oficiales");
  bloque.hidden = !bloque.hidden;
  if (!bloque.hidden) document.getElementById("hectareas-oficiales").focus();
});

document.getElementById("btn-guardar-hectareas-oficiales").addEventListener("click", () => {
  if (!loteActual) return;
  const valor = document.getElementById("hectareas-oficiales").value;
  const hectareasOficiales = valor ? parseFloat(valor) : null;
  db.collection("campanasLote")
    .doc(idDocLote(loteActual))
    .set({ lote: loteActual, hectareasOficiales }, { merge: true })
    .then(() => {
      mostrarToast("Hectáreas oficiales guardadas");
      document.getElementById("bloque-hectareas-oficiales").hidden = true;
    })
    .catch(() => mostrarToast("No se pudo guardar (revisá tu conexión)"));
});

// --- Abrir / cerrar Ficha del lote ---
function abrirFicha(nombreLote) {
  loteActual = nombreLote;
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
  document.getElementById("tab-ficha").classList.add("active");

  actualizarMetaFicha();

  document.querySelectorAll(".form-categoria").forEach((f) => {
    f.hidden = true;
    f.reset();
  });
  document.getElementById("productos-lista").innerHTML = "";
  document.getElementById("fertilizantes-lista").innerHTML = "";
  document.getElementById("siembra-resultado").textContent = "";
  document.getElementById("emergencia-resultado").textContent = "";
  document.getElementById("ficha-historial").hidden = true;
  cargarFotosFormulario();

  const campana = campanaActivaDe(nombreLote);
  document.getElementById("campana-cultivo").value = campana ? campana.cultivo : "Trigo";
  document.getElementById("campana-temporada").value = campana ? campana.temporada : "";
  document.getElementById("campana-hectareas-plan").value = campana && campana.hectareasPlan ? campana.hectareasPlan : "";

  actualizarEtiquetaCampana();
  actualizarCamposSiembraSegunCultivo();
  renderTimeline();
}

document.getElementById("btn-volver-mapa").addEventListener("click", () => {
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
  document.querySelector('.tab-btn[data-tab="mapa"]').classList.add("active");
  document.getElementById("tab-mapa").classList.add("active");
});

document.getElementById("btn-ir-a-mi-lote").addEventListener("click", () => {
  if (!navigator.geolocation) {
    mostrarToast("Este dispositivo no soporta GPS");
    return;
  }
  mostrarToast("Buscando tu ubicación...");
  navigator.geolocation.getCurrentPosition(
    (posicion) => {
      const { latitude, longitude } = posicion.coords;
      ultimaUbicacion = [latitude, longitude];
      const lote = buscarLotePorUbicacion(latitude, longitude, lotesCache);
      if (lote) {
        abrirFicha(lote.nombre);
      } else {
        mostrarToast("No se encontró un lote en tu ubicación actual");
        dibujarMapa();
      }
    },
    () => mostrarToast("No se pudo obtener tu ubicación"),
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

// --- Campaña: guardar y adaptar campos de Siembra según cultivo ---
function actualizarEtiquetaCampana() {
  const campana = campanaActivaDe(loteActual);
  document.getElementById("campana-actual-label").textContent = campana
    ? `Campaña activa: ${campana.cultivo} ${campana.temporada}`
    : "Todavía no asignaste una campaña a este lote.";
}

// --- Avance de campaña: planificado / sembrado / cosechado / producción ---
function sumarCampo(tipo, campo, lote, cultivo, temporada) {
  return cargarRegistros()
    .filter((r) => r.tipo === tipo && r.lote === lote && r.cultivo === cultivo && r.temporada === temporada && r.estado !== "planificada")
    .reduce((suma, r) => suma + (parseFloat(r[campo]) || 0), 0);
}

function calcularAvanceCampana(lote, campana) {
  const sembrado = sumarCampo("siembra", "hectareas", lote, campana.cultivo, campana.temporada);
  const cosechado = sumarCampo("cosecha", "hectareas", lote, campana.cultivo, campana.temporada);
  const produccion = cargarRegistros()
    .filter((r) => r.tipo === "cosecha" && r.lote === lote && r.cultivo === campana.cultivo && r.temporada === campana.temporada)
    .reduce((suma, r) => {
      const ha = parseFloat(r.hectareas) || 0;
      const rinde = parseFloat(r.rendimientoKgHa) || 0;
      return suma + (ha * rinde) / 1000; // toneladas
    }, 0);
  const hectareasPlan = campana.hectareasPlan ? parseFloat(campana.hectareasPlan) : null;
  return { sembrado, cosechado, produccion, hectareasPlan };
}

function actualizarAvanceCampana() {
  const cont = document.getElementById("campana-avance");
  const campana = campanaActivaDe(loteActual);
  if (!campana) {
    cont.hidden = true;
    return;
  }
  const { sembrado, cosechado, produccion, hectareasPlan } = calcularAvanceCampana(loteActual, campana);
  if (!sembrado && !hectareasPlan) {
    cont.hidden = true;
    return;
  }
  cont.hidden = false;

  document.getElementById("avance-sembrado").textContent = `${sembrado.toFixed(1)} ha`;
  document.getElementById("avance-sembrado-etq").textContent = hectareasPlan
    ? `Sembrado (${Math.round((sembrado / hectareasPlan) * 100)}% del plan)`
    : "Sembrado";

  document.getElementById("avance-cosechado").textContent = `${cosechado.toFixed(1)} ha`;
  document.getElementById("avance-cosechado-etq").textContent = sembrado
    ? `Cosechado (${Math.round((cosechado / sembrado) * 100)}%)`
    : "Cosechado";

  document.getElementById("avance-produccion").textContent = `${produccion.toFixed(1)} t`;
}

// --- Clima durante el ciclo del cultivo: desde la siembra confirmada hasta la cosecha (o hasta hoy) ---
const NOMBRES_MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

function calcularClimaPorMes(lote, cultivo, temporada) {
  const siembras = cargarRegistros().filter(
    (r) => r.tipo === "siembra" && r.lote === lote && r.cultivo === cultivo && r.temporada === temporada && r.estado !== "planificada" && r.fecha
  );
  if (!siembras.length) return null;
  const fechaInicio = siembras.map((r) => r.fecha).sort()[0];

  const cosechas = cargarRegistros().filter(
    (r) => r.tipo === "cosecha" && r.lote === lote && r.cultivo === cultivo && r.temporada === temporada && r.fecha
  );
  const fechaFin = cosechas.length ? cosechas.map((r) => r.fecha).sort().slice(-1)[0] : new Date().toISOString().slice(0, 10);
  if (fechaFin < fechaInicio) return null;

  const meses = [];
  let [anio, mes] = fechaInicio.split("-").map(Number);
  const [anioFin, mesFin] = fechaFin.split("-").map(Number);
  while (anio < anioFin || (anio === anioFin && mes <= mesFin)) {
    meses.push({ anio, mes });
    mes++;
    if (mes > 12) {
      mes = 1;
      anio++;
    }
  }

  const climaTodo = typeof climaCache !== "undefined" ? climaCache : [];
  const filas = meses.map(({ anio, mes }) => {
    const inicioMes = `${anio}-${String(mes).padStart(2, "0")}-01`;
    const finMes = `${anio}-${String(mes).padStart(2, "0")}-31`;
    const desde = inicioMes < fechaInicio ? fechaInicio : inicioMes;
    const hasta = finMes > fechaFin ? fechaFin : finMes;
    const lluvia = climaTodo
      .filter((c) => c.tipo === "lluvia" && c.fecha >= desde && c.fecha <= hasta)
      .reduce((suma, c) => suma + (parseFloat(c.mm) || 0), 0);
    const heladas = climaTodo.filter((c) => c.tipo === "helada" && c.fecha >= desde && c.fecha <= hasta).length;
    return { anio, mes, lluvia, heladas };
  });

  const totalLluvia = filas.reduce((s, f) => s + f.lluvia, 0);
  const totalHeladas = filas.reduce((s, f) => s + f.heladas, 0);
  return { fechaInicio, fechaFin, filas, totalLluvia, totalHeladas };
}

function tablaClimaCicloHTML(datos) {
  if (!datos || !datos.filas.length) return "";
  const filasHtml = datos.filas
    .map(
      (f) => `
        <tr>
          <td>${NOMBRES_MESES_CORTOS[f.mes - 1]} ${f.anio}</td>
          <td class="num">${f.lluvia.toFixed(1)} mm</td>
          <td class="num">${f.heladas}</td>
        </tr>
      `
    )
    .join("");
  return `
    <h3>☔❄️ Clima durante el ciclo</h3>
    <div class="tabla-stock-wrap">
      <table class="tabla-stock">
        <thead><tr><th>Mes</th><th class="num">Lluvia</th><th class="num">Heladas</th></tr></thead>
        <tbody>
          ${filasHtml}
          <tr class="fila-total-tabla">
            <td>Total</td>
            <td class="num">${datos.totalLluvia.toFixed(1)} mm</td>
            <td class="num">${datos.totalHeladas}</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

function actualizarClimaCiclo(cultivo, temporada) {
  const cont = document.getElementById("campana-clima");
  const datos = calcularClimaPorMes(loteActual, cultivo, temporada);
  if (!datos) {
    cont.hidden = true;
    cont.innerHTML = "";
    return;
  }
  cont.hidden = false;
  cont.innerHTML = tablaClimaCicloHTML(datos);
}

function calcularCoberturaCiclo(lote, cultivo, temporada) {
  const filas = cargarRegistros()
    .filter(
      (r) =>
        r.tipo === "malezas" &&
        r.lote === lote &&
        r.cultivo === cultivo &&
        r.temporada === temporada &&
        r.coberturaVerde !== undefined &&
        r.coberturaVerde !== ""
    )
    .map((r) => ({ fecha: r.fecha, coberturaVerde: parseFloat(r.coberturaVerde) }))
    .sort((a, b) => (a.fecha || "").localeCompare(b.fecha || ""));
  return filas.length ? filas : null;
}

function tablaCoberturaCicloHTML(filas) {
  const filasHtml = filas
    .map((f) => `<tr><td>${escapeHtml(f.fecha || "")}</td><td class="num">${f.coberturaVerde}%</td></tr>`)
    .join("");
  return `
    <h3>🌿 Cobertura verde durante el ciclo</h3>
    <div class="tabla-stock-wrap">
      <table class="tabla-stock">
        <thead><tr><th>Fecha</th><th class="num">Cobertura</th></tr></thead>
        <tbody>${filasHtml}</tbody>
      </table>
    </div>
  `;
}

function actualizarCoberturaCiclo(cultivo, temporada) {
  const cont = document.getElementById("campana-cobertura");
  const filas = calcularCoberturaCiclo(loteActual, cultivo, temporada);
  if (!filas) {
    cont.hidden = true;
    cont.innerHTML = "";
    return;
  }
  cont.hidden = false;
  cont.innerHTML = tablaCoberturaCicloHTML(filas);
}

document.getElementById("btn-guardar-campana").addEventListener("click", () => {
  const cultivo = document.getElementById("campana-cultivo").value;
  const temporada = document.getElementById("campana-temporada").value.trim();
  const hectareasPlanValor = document.getElementById("campana-hectareas-plan").value;
  const hectareasPlan = hectareasPlanValor ? parseFloat(hectareasPlanValor) : null;
  if (!temporada) {
    mostrarToast("Ingresá la temporada (ej: 26/27)");
    return;
  }
  db.collection("campanasLote")
    .doc(idDocLote(loteActual))
    .set({ cultivo, temporada, hectareasPlan, lote: loteActual }, { merge: true })
    .then(() => {
      actualizarEtiquetaCampana();
      renderTimeline();
      mostrarToast("Campaña guardada");
    })
    .catch(() => mostrarToast("No se pudo guardar (revisá tu conexión)"));
});

document.getElementById("campana-cultivo").addEventListener("change", actualizarCamposSiembraSegunCultivo);

function actualizarCamposSiembraSegunCultivo() {
  const cultivo = document.getElementById("campana-cultivo").value;
  const esTrigo = cultivo === "Trigo";
  document.getElementById("siembra-campo-trigo").hidden = !esTrigo;
  document.getElementById("siembra-campo-otros").hidden = esTrigo;
}

// --- Chips de categoría: acordeón (solo un formulario abierto a la vez) ---
let edicionActual = null; // { id, tipo } del registro que se está editando, o null si es carga nueva

function salirModoEdicion(form) {
  edicionActual = null;
  form.reset();
  const boton = form.querySelector('button[type="submit"]');
  if (boton) boton.textContent = "Guardar";
}

document.getElementById("chips-categorias").addEventListener("click", (e) => {
  const btn = e.target.closest(".chip-categoria");
  if (!btn) return;
  const form = document.getElementById("form-" + btn.dataset.cat);
  const estabaAbierto = !form.hidden;
  document.querySelectorAll(".form-categoria").forEach((f) => (f.hidden = true));
  form.hidden = estabaAbierto;
  if (form.id === "form-pulverizacion") document.getElementById("productos-lista").innerHTML = "";
  if (form.id === "form-siembra") document.getElementById("fertilizantes-lista").innerHTML = "";
  if (form.id === "form-malezas") cargarFotosFormulario();
  salirModoEdicion(form);
  if (!form.hidden) {
    const fechaInput = form.querySelector('[name="fecha"]');
    if (fechaInput && !fechaInput.value) fechaInput.valueAsDate = new Date();
    if (form.id === "form-pulverizacion") agregarFilaProducto();
    if (form.id === "form-siembra") {
      agregarFilaFertilizante({ nombre: "Urea" });
      agregarFilaFertilizante({ nombre: "Superfosfato Simple" });
    }
    if (form.id === "form-emergencia") {
      actualizarCampoVariedadEmergencia();
      actualizarResultadoEmergencia();
    }
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }
});

// --- Editar un registro existente ---
function editarRegistro(id) {
  const registro = cargarRegistros().find((r) => r.id === id);
  if (!registro) return;
  const form = document.getElementById("form-" + registro.tipo);

  document.querySelectorAll(".form-categoria").forEach((f) => {
    if (f !== form) f.hidden = true;
  });
  form.hidden = false;

  form.reset();
  document.getElementById("productos-lista").innerHTML = "";
  document.getElementById("fertilizantes-lista").innerHTML = "";

  Object.keys(registro).forEach((campo) => {
    if (form.elements[campo]) form.elements[campo].value = registro[campo];
  });

  if (registro.tipo === "malezas") {
    cargarFotosFormulario(fotosDeRegistro(registro), indiceCoberturaDe(registro));
  }
  if (form.elements["esPlan"]) {
    form.elements["esPlan"].checked = registro.estado === "planificada";
  }
  if (registro.tipo === "pulverizacion") {
    (registro.productos || []).forEach((p) => agregarFilaProducto(p));
    if (!document.getElementById("productos-lista").children.length) agregarFilaProducto();
  }
  if (registro.tipo === "siembra") {
    document.getElementById("campana-cultivo").value = registro.cultivo;
    actualizarCamposSiembraSegunCultivo();
    (registro.fertilizantes || []).forEach((f) => agregarFilaFertilizante(f));
    if (!document.getElementById("fertilizantes-lista").children.length) {
      agregarFilaFertilizante({ nombre: "Urea" });
      agregarFilaFertilizante({ nombre: "Superfosfato Simple" });
    }
    actualizarResultadoSiembra();
  }
  if (registro.tipo === "emergencia") {
    actualizarCampoVariedadEmergencia();
    if (form.elements["variedad"]) form.elements["variedad"].value = registro.variedad || "";
    actualizarResultadoEmergencia();
  }

  edicionActual = { id: registro.id, tipo: registro.tipo };
  const boton = form.querySelector('button[type="submit"]');
  if (boton) boton.textContent = "Guardar cambios";
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

// --- Cálculo de semillas/ha (Siembra) ---
function calcularSemillasSiembra(datos, cultivo) {
  let semillasHaBruto = null;
  if (cultivo === "Trigo") {
    const dosis = parseFloat(datos.dosisKgHa);
    const pmg = parseFloat(datos.pmg);
    if (dosis > 0 && pmg > 0) semillasHaBruto = (dosis * 1000000) / pmg;
  } else {
    const semMetro = parseFloat(datos.semillasPorMetro);
    const distCm = parseFloat(datos.distanciaCm);
    if (semMetro > 0 && distCm > 0) semillasHaBruto = semMetro * (1000000 / distCm);
  }
  const pg = parseFloat(datos.pg);
  const semillasHaViables = semillasHaBruto != null && pg > 0 ? semillasHaBruto * (pg / 100) : null;
  return { semillasHaBruto, semillasHaViables };
}

function actualizarResultadoSiembra() {
  const form = document.getElementById("form-siembra");
  const datos = Object.fromEntries(new FormData(form).entries());
  const cultivo = document.getElementById("campana-cultivo").value;
  const { semillasHaBruto, semillasHaViables } = calcularSemillasSiembra(datos, cultivo);
  const p = document.getElementById("siembra-resultado");
  if (semillasHaViables != null) {
    p.textContent = `Semillas/ha viables (con PG): ≈ ${Math.round(semillasHaViables).toLocaleString("es-AR")}`;
  } else if (semillasHaBruto != null) {
    p.textContent = `Semillas/ha (cargá el PG para ajustar): ≈ ${Math.round(semillasHaBruto).toLocaleString("es-AR")}`;
  } else {
    p.textContent = "";
  }
}

document.getElementById("form-siembra").addEventListener("input", actualizarResultadoSiembra);

// --- Cálculo de coeficiente de logro (Emergencia) ---
function siembrasDeCampanaActual() {
  const campana = campanaActivaDe(loteActual);
  if (!campana) return [];
  return cargarRegistros()
    .filter((r) => r.tipo === "siembra" && r.lote === loteActual && r.cultivo === campana.cultivo && r.temporada === campana.temporada && r.estado !== "planificada")
    .sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));
}

// Si el lote tiene más de un híbrido/variedad sembrado en la campaña activa, hay que aclarar a
// cuál corresponde el conteo (variedad); si no, se sigue usando la siembra más reciente sin pedir nada.
function buscarSiembraActual(variedad) {
  const siembras = siembrasDeCampanaActual();
  if (variedad) return siembras.find((s) => s.variedad === variedad) || null;
  return siembras[0] || null;
}

// Muestra el selector de variedad en el form de Emergencia solo cuando hace falta (2+ híbridos
// distintos sembrados en la campaña activa de este lote) — si hay uno solo, no se pide nada.
function actualizarCampoVariedadEmergencia() {
  const label = document.getElementById("emergencia-variedad-label");
  const select = document.getElementById("emergencia-variedad");
  if (!label || !select) return;
  const variedades = [...new Set(siembrasDeCampanaActual().map((s) => s.variedad).filter(Boolean))];
  if (variedades.length > 1) {
    label.hidden = false;
    select.required = true;
    select.innerHTML = '<option value="">— Elegí cuál —</option>' + variedades.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
  } else {
    label.hidden = true;
    select.required = false;
    select.innerHTML = "";
  }
}

function actualizarResultadoEmergencia() {
  const form = document.getElementById("form-emergencia");
  const plantasM2 = parseFloat(form.elements["plantasM2"].value);
  const variedadElegida = form.elements["variedad"] ? form.elements["variedad"].value : "";
  const label = document.getElementById("emergencia-variedad-label");
  const p = document.getElementById("emergencia-resultado");
  if (label && !label.hidden && !variedadElegida) {
    p.textContent = "Elegí a qué híbrido corresponde este conteo para calcular el logro.";
    return;
  }
  const siembra = buscarSiembraActual(variedadElegida);
  if (!siembra || !siembra.semillasHaViables) {
    p.textContent = "Cargá primero una Siembra con PG y densidad para calcular el logro.";
    return;
  }
  if (!(plantasM2 > 0)) {
    p.textContent = "";
    return;
  }
  const logro = ((plantasM2 * 10000) / siembra.semillasHaViables) * 100;
  p.textContent = `Coeficiente de logro: ≈ ${logro.toFixed(1)}%`;
}

document.getElementById("form-emergencia").addEventListener("input", actualizarResultadoEmergencia);

// --- Guardar registros de cada categoría ---
function requiereCampana() {
  const campana = campanaActivaDe(loteActual);
  if (!campana) {
    mostrarToast("Primero asigná una campaña a este lote");
    return null;
  }
  return campana;
}

function guardarRegistroCategoria(tipo, datosExtra) {
  if (edicionActual && edicionActual.tipo === tipo) {
    return db.collection("registros").doc(edicionActual.id).update(datosExtra);
  }
  const campana = requiereCampana();
  if (!campana) return null;
  const registro = {
    tipo,
    lote: loteActual,
    cultivo: campana.cultivo,
    temporada: campana.temporada,
    creado: new Date().toISOString(),
    ...datosExtra,
  };
  return db.collection("registros").add(registro);
}

document.getElementById("form-malezas").addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target;
  const editando = !!edicionActual;
  if (fotosPreparandose) {
    mostrarToast("Esperá a que terminen de prepararse las fotos");
    return;
  }
  const boton = form.querySelector('[type="submit"]');
  const datos = Object.fromEntries(new FormData(form).entries());
  const indice = indiceCobertura;
  const lote = loteActual;
  const edicion = edicionActual;
  boton.disabled = true;
  // Se calcula acá (y no se usa el número en pantalla) por si se toca Guardar antes de que termine.
  Promise.all([
    ajustarFotosParaGuardar(fotosActuales.slice()),
    indice !== null ? calcularCoberturaVerde(fotosActuales[indice]).catch(() => null) : null,
  ])
    .then(([fotos, cobertura]) => {
      boton.disabled = false;
      // Achicar las fotos tarda un momento: si mientras tanto se cambió de lote o de registro, no guardar.
      if (loteActual !== lote || edicionActual !== edicion) {
        mostrarToast("No se guardó el monitoreo: cambiaste de pantalla");
        return;
      }
      datos.foto = fotos[0] || "";
      datos.fotosExtra = fotos.slice(1);
      datos.coberturaFoto = cobertura != null ? indice : "";
      datos.coberturaVerde = cobertura != null ? cobertura : "";
      const promesa = guardarRegistroCategoria("malezas", datos);
      if (!promesa) return;
      promesa
        .then(() => {
          salirModoEdicion(form);
          cargarFotosFormulario();
          form.hidden = true;
          mostrarToast(editando ? "Malezas actualizadas" : "Malezas guardadas");
          renderTimeline();
        })
        .catch(() => mostrarToast("No se pudo guardar (revisá tu conexión)"));
    })
    .catch(() => {
      boton.disabled = false;
      mostrarToast("No se pudieron preparar las fotos");
    });
});

document.getElementById("form-pulverizacion").addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target;
  const editando = !!edicionActual;
  const datos = Object.fromEntries(new FormData(form).entries());
  const estado = datos.esPlan ? "planificada" : "confirmada";
  delete datos.esPlan;
  const productos = [...document.querySelectorAll("#productos-lista .producto-fila")]
    .map((fila) => ({
      nombre: fila.querySelector(".producto-nombre").value.trim(),
      dosis: fila.querySelector(".producto-dosis").value,
      unidad: fila.querySelector(".producto-unidad").value,
    }))
    .filter((p) => p.nombre);
  const promesa = guardarRegistroCategoria("pulverizacion", { ...datos, productos, estado });
  if (!promesa) return;
  promesa
    .then(() => {
      salirModoEdicion(form);
      document.getElementById("productos-lista").innerHTML = "";
      form.hidden = true;
      mostrarToast(editando ? (estado === "planificada" ? "Plan actualizado" : "Pulverización actualizada") : (estado === "planificada" ? "Plan guardado" : "Pulverización guardada"));
      renderTimeline();
    })
    .catch(() => mostrarToast("No se pudo guardar (revisá tu conexión)"));
});

document.getElementById("form-siembra").addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target;
  const editando = !!edicionActual;
  const datos = Object.fromEntries(new FormData(form).entries());
  const estado = datos.esPlan ? "planificada" : "confirmada";
  delete datos.esPlan;
  const cultivo = document.getElementById("campana-cultivo").value;
  const { semillasHaBruto, semillasHaViables } = calcularSemillasSiembra(datos, cultivo);
  const fertilizantes = [...document.querySelectorAll("#fertilizantes-lista .producto-fila")]
    .map((fila) => ({
      nombre: fila.querySelector(".fertilizante-nombre").value.trim(),
      dosis: fila.querySelector(".fertilizante-dosis").value,
    }))
    .filter((f) => f.nombre && f.dosis);
  const promesa = guardarRegistroCategoria("siembra", { ...datos, semillasHaBruto, semillasHaViables, fertilizantes, estado });
  if (!promesa) return;
  promesa
    .then(() => {
      salirModoEdicion(form);
      document.getElementById("siembra-resultado").textContent = "";
      document.getElementById("fertilizantes-lista").innerHTML = "";
      form.hidden = true;
      mostrarToast(editando ? (estado === "planificada" ? "Plan actualizado" : "Siembra actualizada") : (estado === "planificada" ? "Plan guardado" : "Siembra guardada"));
      renderTimeline();
    })
    .catch(() => mostrarToast("No se pudo guardar (revisá tu conexión)"));
});

document.getElementById("form-emergencia").addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target;
  const editando = !!edicionActual;
  const datos = Object.fromEntries(new FormData(form).entries());
  const siembra = buscarSiembraActual(datos.variedad);
  let coeficienteLogro = "";
  if (siembra && siembra.semillasHaViables && datos.plantasM2) {
    coeficienteLogro = (((parseFloat(datos.plantasM2) * 10000) / siembra.semillasHaViables) * 100).toFixed(1);
  }
  const promesa = guardarRegistroCategoria("emergencia", { ...datos, coeficienteLogro });
  if (!promesa) return;
  promesa
    .then(() => {
      salirModoEdicion(form);
      document.getElementById("emergencia-resultado").textContent = "";
      form.hidden = true;
      mostrarToast(editando ? "Emergencia actualizada" : "Emergencia guardada");
      renderTimeline();
    })
    .catch(() => mostrarToast("No se pudo guardar (revisá tu conexión)"));
});

document.getElementById("form-cosecha").addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target;
  const editando = !!edicionActual;
  const datos = Object.fromEntries(new FormData(form).entries());
  const promesa = guardarRegistroCategoria("cosecha", datos);
  if (!promesa) return;
  promesa
    .then(() => {
      salirModoEdicion(form);
      form.hidden = true;
      mostrarToast(editando ? "Cosecha actualizada" : "Cosecha guardada");
      renderTimeline();
    })
    .catch(() => mostrarToast("No se pudo guardar (revisá tu conexión)"));
});

document.getElementById("form-laboreo").addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target;
  const editando = !!edicionActual;
  const datos = Object.fromEntries(new FormData(form).entries());
  const promesa = guardarRegistroCategoria("laboreo", datos);
  if (!promesa) return;
  promesa
    .then(() => {
      salirModoEdicion(form);
      form.hidden = true;
      mostrarToast(editando ? "Laboreo actualizado" : "Laboreo guardado");
      renderTimeline();
    })
    .catch(() => mostrarToast("No se pudo guardar (revisá tu conexión)"));
});

// --- Línea de tiempo ---
function renderTimeline() {
  actualizarAvanceCampana();
  const cont = document.getElementById("ficha-timeline");
  const campana = campanaActivaDe(loteActual);
  if (!campana) {
    cont.innerHTML = '<p class="vacio">Asigná una campaña para empezar a cargar datos.</p>';
    document.getElementById("campana-clima").hidden = true;
    document.getElementById("campana-cobertura").hidden = true;
    return;
  }
  actualizarClimaCiclo(campana.cultivo, campana.temporada);
  actualizarCoberturaCiclo(campana.cultivo, campana.temporada);
  const registros = cargarRegistros()
    .filter((r) => r.lote === loteActual && r.cultivo === campana.cultivo && r.temporada === campana.temporada)
    .sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));

  cont.innerHTML = registros.length
    ? registros.map(renderTarjetaTimeline).join("")
    : '<p class="vacio">Todavía no hay datos cargados en esta campaña.</p>';
}

function renderTarjetaTimeline(r) {
  const detalle = detalleParaMostrar(r);
  const esPlan = r.estado === "planificada";
  return `
    <div class="registro-card${esPlan ? " es-plan" : ""}">
      <div class="fila-top">
        <span class="tipo-badge">${escapeHtml(NOMBRES_CATEGORIA[r.tipo] || r.tipo)}</span>
        <span class="lote-fecha">${escapeHtml(r.fecha || "")}</span>
      </div>
      ${esPlan ? '<span class="badge-plan">📋 PLANIFICADA</span>' : ""}
      <dl>${detalle}</dl>
      <div class="tarjeta-acciones">
        ${esPlan ? `<button class="btn-confirmar" data-id="${r.id}">✓ Confirmar</button>` : ""}
        <button class="btn-editar" data-id="${r.id}">Editar</button>
        <button class="btn-eliminar" data-id="${r.id}">Eliminar</button>
      </div>
    </div>
  `;
}

// --- Estimador de rendimiento: compara la estimación cargada en Monitoreo contra el rendimiento real de Cosecha ---
function buscarEstimacionRendimiento(r) {
  return cargarRegistros()
    .filter((x) => x.tipo === "malezas" && x.lote === r.lote && x.cultivo === r.cultivo && x.temporada === r.temporada && x.rendimientoEstimado)
    .sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""))[0] || null;
}

function detalleParaMostrar(r) {
  if (r.tipo === "pulverizacion") {
    const haReales = parseFloat(r.hectareasReales) || 0;
    const tarifa = parseFloat(r.tarifaUsdHa) || 0;
    const productosTexto = (r.productos || [])
      .map((p) => {
        const total = haReales > 0 ? ` (total: ${(parseFloat(p.dosis) * haReales).toLocaleString("es-AR", { maximumFractionDigits: 1 })} ${p.unidad})` : "";
        return `${p.nombre} — ${p.dosis} ${p.unidad}/ha${total}`;
      })
      .join("; ");
    const filas = [
      ["Momento", r.momento],
      ["Hectáreas pulverizadas (real)", haReales > 0 ? `${haReales.toLocaleString("es-AR")} ha` : ""],
      ["Productos", productosTexto],
      ["Contratista", r.contratista],
      ["Tarifa (USD/ha)", tarifa > 0 ? `${tarifa.toLocaleString("es-AR")} USD/ha${haReales > 0 ? ` (monto: US$ ${(tarifa * haReales).toLocaleString("es-AR", { maximumFractionDigits: 2 })})` : ""}` : ""],
      ["Observaciones", r.observaciones],
    ];
    return filas.filter(([, v]) => v).map(([label, v]) => `<dt>${label}</dt><dd>${escapeHtml(v)}</dd>`).join("");
  }
  const campos = CAMPOS_CATEGORIA[r.tipo] || [];
  let html = campos
    .filter((c) => !["fecha", "lote", "cultivo", "temporada"].includes(c) && r[c])
    .map((c) => `<dt>${ETIQUETAS_CAMPO[c] || c}</dt><dd>${escapeHtml(String(r[c]))}</dd>`)
    .join("");
  if (r.tipo === "siembra") {
    const fertTexto = (r.fertilizantes || []).map((f) => `${f.nombre} — ${f.dosis} kg/ha`).join("; ");
    if (fertTexto) html += `<dt>Fertilización</dt><dd>${escapeHtml(fertTexto)}</dd>`;
  }
  if (r.tipo === "malezas") {
    const fotos = fotosDeRegistro(r);
    if (fotos.length) {
      const elegida = indiceCoberturaDe(r);
      html += `<dd class="fotos-timeline${fotos.length > 1 ? " varias" : ""}">` +
        fotos.map((foto, i) => `<img src="${foto}" class="foto-timeline${fotos.length > 1 && i === elegida ? " de-cobertura" : ""}" alt="Foto ${i + 1} del monitoreo">`).join("") +
        "</dd>";
    }
  }
  if (r.tipo === "cosecha" && r.rendimientoKgHa) {
    const estimacion = buscarEstimacionRendimiento(r);
    if (estimacion) {
      const estimado = parseFloat(estimacion.rendimientoEstimado);
      const real = parseFloat(r.rendimientoKgHa);
      if (estimado > 0) {
        const diffPct = ((real - estimado) / estimado) * 100;
        const signo = diffPct >= 0 ? "+" : "";
        html += `<dt>Vs. estimación</dt><dd>Estimabas ${Math.round(estimado).toLocaleString("es-AR")} kg/ha (${signo}${diffPct.toFixed(1)}%)</dd>`;
      }
    }
  }
  return html;
}

document.getElementById("ficha-timeline").addEventListener("click", (e) => {
  const foto = e.target.closest(".foto-timeline");
  if (foto) {
    const grupo = [...foto.parentElement.querySelectorAll(".foto-timeline")];
    abrirVisor(grupo.map((img) => img.src), grupo.indexOf(foto));
    return;
  }
  const btnConfirmar = e.target.closest(".btn-confirmar");
  if (btnConfirmar) {
    db.collection("registros")
      .doc(btnConfirmar.dataset.id)
      .update({ estado: "confirmada" })
      .then(() => mostrarToast("Confirmado"))
      .catch(() => mostrarToast("No se pudo confirmar (revisá tu conexión)"));
    return;
  }
  const btnEditar = e.target.closest(".btn-editar");
  if (btnEditar) {
    editarRegistro(btnEditar.dataset.id);
    return;
  }
  const btn = e.target.closest(".btn-eliminar");
  if (!btn) return;
  if (!confirm("¿Eliminar este registro? Vas a poder recuperarlo desde la Papelera.")) return;
  db.collection("registros")
    .doc(btn.dataset.id)
    .update({ eliminado: true, eliminadoEn: new Date().toISOString() })
    .then(() => renderTimeline())
    .catch(() => mostrarToast("No se pudo eliminar (revisá tu conexión)"));
});

// --- Historial de campañas anteriores ---
document.getElementById("btn-ver-historial").addEventListener("click", () => {
  const cont = document.getElementById("ficha-historial");
  cont.hidden = !cont.hidden;
  if (!cont.hidden) renderHistorial();
});

function renderHistorial() {
  const cont = document.getElementById("ficha-historial");
  const campanaActiva = campanaActivaDe(loteActual);
  const registros = cargarRegistros().filter((r) => r.lote === loteActual);
  const combos = new Map();
  registros.forEach((r) => {
    if (campanaActiva && r.cultivo === campanaActiva.cultivo && r.temporada === campanaActiva.temporada) return;
    const clave = `${r.cultivo}__${r.temporada}`;
    if (!combos.has(clave)) combos.set(clave, { cultivo: r.cultivo, temporada: r.temporada, cantidad: 0 });
    combos.get(clave).cantidad++;
  });
  if (combos.size === 0) {
    cont.innerHTML = '<p class="vacio">No hay campañas anteriores para este lote.</p>';
    return;
  }
  cont.innerHTML = [...combos.values()]
    .map(
      (c) =>
        `<button type="button" class="btn-secundario btn-historial-item" data-cultivo="${escapeHtml(c.cultivo)}" data-temporada="${escapeHtml(c.temporada)}">${escapeHtml(c.cultivo)} ${escapeHtml(c.temporada)} (${c.cantidad})</button>`
    )
    .join("");
}

document.getElementById("ficha-historial").addEventListener("click", (e) => {
  const btn = e.target.closest(".btn-historial-item");
  if (!btn) return;
  renderTimelineDeCampana(btn.dataset.cultivo, btn.dataset.temporada);
});

function renderTimelineDeCampana(cultivo, temporada) {
  const cont = document.getElementById("ficha-timeline");
  const registros = cargarRegistros()
    .filter((r) => r.lote === loteActual && r.cultivo === cultivo && r.temporada === temporada)
    .sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));
  cont.innerHTML =
    `<p class="campana-actual-label">Viendo campaña anterior: ${escapeHtml(cultivo)} ${escapeHtml(temporada)}
      <button type="button" id="btn-volver-campana-activa" class="btn-secundario">Volver a la actual</button>
    </p>` + (registros.length ? registros.map(renderTarjetaTimeline).join("") : '<p class="vacio">Sin registros.</p>');
  document.getElementById("btn-volver-campana-activa").addEventListener("click", renderTimeline);
  actualizarClimaCiclo(cultivo, temporada);
  actualizarCoberturaCiclo(cultivo, temporada);
}
