/**
 * =============================================================================
 * 0. NÚCLEO GLOBAL (Variables, Autenticación y Utilidades) vsc
 * =============================================================================
 */
const DEBUG = false;

// Registro del service worker (permite instalar la app en el celular).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      // El navegador por su cuenta puede tardar hasta 24h en volver a chequear
      // si sw.js cambió (sobre todo si la pestaña se queda abierta todo el
      // día, como hace SAIRA) -- pedimos el chequeo nosotros mismos: al volver
      // a la pestaña, y cada 5 minutos mientras esté abierta.
      const chequearActualizacion = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') chequearActualizacion();
      });
      setInterval(chequearActualizacion, 5 * 60 * 1000);
    }).catch((e) => console.error('[SW] registro falló:', e));

    // sw.js ya hace skipWaiting()+clients.claim(), así que en cuanto un
    // service worker nuevo toma control dispara este evento -- recargamos
    // la pestaña para que use el app.js/index.html nuevos (clients.claim()
    // por sí solo NO recarga lo que ya estaba cargado en memoria).
    let yaRecargando = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (yaRecargando) return;
      yaRecargando = true;
      window.location.reload();
    });
  });
}

if (DEBUG) {
  window.addEventListener('error', (e) => {
    console.error('[GLOBAL ERROR]', e.message, e.filename, e.lineno + ':' + e.colno, e.error?.stack || '');
    if (window.toast) toast("⚠️ JS error: " + e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    console.error('[PROMISE REJECTION]', e.reason);
    if (window.toast) toast("⚠️ Acción rechazada: " + (e.reason?.message || e.reason));
  });
}

function verificarModoMantenimiento() {
  const params = new URLSearchParams(window.location.search);
  const esBypassAdmin = params.get('admin') === '1' || params.get('mode') === 'admin';

  const cardMantenimiento = document.getElementById('maintenance-card');
  const cardLogin = document.getElementById('form-login-card');

  // 1. Si entra con URL de administración (?admin=1), forzar Login
  if (esBypassAdmin) {
    if (cardMantenimiento) cardMantenimiento.style.display = 'none';
    if (cardLogin) cardLogin.style.display = 'block';
    return;
  }

  // 2. Consulta al backend mediante el canal netRun()
  netRun()
    .withSuccessHandler(res => {
      const enMantenimiento = res && res.mantenimiento === true;

      if (enMantenimiento) {
        if (cardMantenimiento) cardMantenimiento.style.display = 'block';
        if (cardLogin) cardLogin.style.display = 'none';
      } else {
        if (cardMantenimiento) cardMantenimiento.style.display = 'none';
        if (cardLogin) cardLogin.style.display = 'block';
      }
    })
    .withFailureHandler(err => {
      console.warn("⚠️ No se pudo consultar el modo mantenimiento:", err);
      if (cardMantenimiento) cardMantenimiento.style.display = 'none';
      if (cardLogin) cardLogin.style.display = 'block';
    })
    .api_obtenerModoMantenimiento();
}

// Cada 60 s: si hay sesión iniciada y el modo mantenimiento está activo, cierra la sesión.
// La entrada de administración (?admin=1) no se vigila, porque es la que se usa durante el mantenimiento.
function vigilarMantenimiento() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('admin') === '1' || params.get('mode') === 'admin') return;
  setInterval(() => {
    if (!getAuthToken()) return;
    fetch(GAS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ functionName: 'api_obtenerModoMantenimiento', parameters: [] })
    })
      .then(r => r.json())
      .then(r => { if (r?.result?.mantenimiento === true && getAuthToken()) cerrarSesion(true); })
      .catch(() => {});
  }, 60000);
}

// --- Gestión de Sesión y Token (sessionStorage) ---
function getAuthToken(){ return sessionStorage.getItem('AUTH_TOKEN') || ''; }
function setAuthToken(t){ if (t) sessionStorage.setItem('AUTH_TOKEN', t); }
function setAuthUser(u){ if (u) sessionStorage.setItem('AUTH_USER', u); }
function clearAuth() {
  try {
    sessionStorage.removeItem('AUTH_TOKEN');
    sessionStorage.removeItem('AUTH_USER');
    sessionStorage.removeItem('AUTH_EXPIRE');
  } catch (e) {console.warn('Error al limpiar sesión:', e);}
}
const totalDepas = window.LISTAS?.depaIds?.length || 0;

// --- Identificación de Usuario Activo ---
window.usuarioActivo = window.usuarioActivo || (() => {
  try {
    return sessionStorage.getItem('AUTH_USER') || 'UNKNOWN';
  } catch (e) {return 'UNKNOWN_LOK';}
});

// Comprobación directa usando la fecha guardada previamente por tu sistema
function isSessionExpired() {
  const expire = sessionStorage.getItem('AUTH_EXPIRE');
  if (!expire) return true;
  return Date.now() > parseInt(expire, 10);
}

// --- Validación desde el Formulario conectada a tu Backend ---
function validarIngreso(event) {
  event.preventDefault();

  const userEl = document.getElementById("login-user");
  const passEl = document.getElementById("login-pass");
  const userInput = (userEl?.value || '').trim().toUpperCase();
  const passInput = (passEl?.value || '').trim();
  const errorMsg = document.getElementById("login-error");
  
  // Resguardo para encontrar el botón de envío
  const form = event.target;
  const btnSubmit = form.querySelector('button[type="submit"]') || form.querySelector('button') || document.getElementById('btnLogin');

  if (!userInput || !passInput) {
    if (errorMsg) {
      errorMsg.style.display = "flex";
      const txt = errorMsg.querySelector('span') || errorMsg;
      txt.textContent = "Ingrese usuario y contraseña.";
    }
    return;
  }

  // Estado de carga visual en el botón
  if (btnSubmit) {
    btnSubmit.disabled = true;
    btnSubmit.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Validando...';
  }
  if (errorMsg) errorMsg.style.display = "none";

  netRun()
    .withSuccessHandler(res => {
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.innerHTML = '<span>Iniciar Sesión</span> <i class="fa-solid fa-arrow-right"></i>';
      }

      if (res && res.ok && res.token) {
        // 1. Guardar Token
        setAuthToken(res.token);

        // 2. Guardar Usuario
        const usuarioFinal = res.user || userInput;
        setAuthUser(usuarioFinal);

        // 3. Establecer Expiración de 2 horas
        const expireTime = Date.now() + (7200 * 1000);
        sessionStorage.setItem('AUTH_EXPIRE', expireTime.toString());

        // 4. Limpiar campos al ingresar con éxito
        if (userEl) userEl.value = '';
        if (passEl) passEl.value = '';

        // 5. Ocultar Login y Mostrar App
        mostrarAplicacion();
      } else {
        // Error de credenciales
        if (errorMsg) {
          errorMsg.style.display = "flex";
          const txt = errorMsg.querySelector('span') || errorMsg;
          txt.textContent = res?.error || "Usuario | PIN  incorrectos.";
        }
        if (passEl) {
          passEl.value = '';
          passEl.focus();
        }
      }
    })
    .withFailureHandler(err => {
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.innerHTML = '<span>Iniciar Sesión</span> <i class="fa-solid fa-arrow-right"></i>';
      }

      console.error("❌ Error de red o servidor:", err);
      if (errorMsg) {
        errorMsg.style.display = "flex";
        const txt = errorMsg.querySelector('span') || errorMsg;
        txt.textContent = "Error de conexión con el servidor: " + (err?.message || String(err));
      }
      if (passEl) passEl.value = '';
    })
    // ✅ Se envían solo usuario y contraseña para la autenticación inicial
    .api_auth_check('', userInput, passInput);
}
    
// 3. Control de Vistas
// 🎯 Se ejecuta justo al iniciar sesión con éxito (llamada desde mostrarAplicacion),
// y también en la carga inicial de la página si la sesión ya era válida.
// El flag evita que se dispare dos veces (ej: login + refresh casi simultáneos).
function initApp() {
  if (window.__appInitialized) return;
  window.__appInitialized = true;

  iniServicesDepas();
  setupRouter();
  setupDeudas?.();
  setupComuna?.();
  contometros_loadStyled({}, contometros_renderStyled);
  setupContometros();
  setupSync();
  setupBancoFormModal?.();
  setupRecibos?.();
  cargarModuloServicios?.();
  netRun().calSaldosNew();
}

function mostrarAplicacion() {
  const loginScreen = document.getElementById("login-screen");
  if (loginScreen) loginScreen.style.display = "none";
  if (typeof initApp === "function") {
    initApp();}
}

function cerrarSesion(forceReload = false) {
  clearAuth();
  const loginScreen = document.getElementById("login-screen");
  if (loginScreen) loginScreen.style.display = "flex";
  if (forceReload) {window.location.reload();}
}

// 🎯 Función de carga inicial de listas Depas/Servicios
function iniServicesDepas() {
  netRun()
    .withSuccessHandler((res) => {
      const depas = res?.depaIds || (Array.isArray(res) ? res : []);
      const servs = res?.servIds || [];

      // 1. Guarda en memoria RAM global
      window.LISTAS = window.LISTAS || {};
      window.LISTAS.depaIds = depas;
      window.LISTAS.servIds = servs;

      // 2. Actualiza el título de la pestaña del navegador inmediatamente
      if (depas.length > 0) {
        document.title = tituloApp(depas.length);
      }

      // 3. Hidrata los Sets para que DataBank pinte colores al instante
      hidratarSetsGlobales(depas, servs);

      // 4. Si el selector ya está en el DOM, lo puebla
      popularCombo(depas);
    })
    .withFailureHandler((err) => {
      console.error('Error al inicializar listas y departamentos:', err);
    })
    .getListasIdBanco();
}

/////////////////////////////////////////////////////////////////////////////////////////////////////////

//  SWICHT URL PARA CONEXION publica de tu Web App en: GAS / VERCEL 'COEXION AL BACKEND'
const GAS_API_URL = "https://backend-zeta-coral-88.vercel.app/api/rpc";
//const GAS_API_URL = "https://script.google.com/macros/s/AKfycbzFqp2a1_zQPrw_1syxd9yl_nSHhiUN7f00LqxQSZzclgp1CzOrm2Vrijv31RP2dO_yew/exec";

// --- Motor Principal netRun (Conexión Directa e Híbrida a Apps Script) ---
window.netRun = function () {
  let successFn = () => {};
  let failureFn = () => {};
  const proxy = new Proxy({}, {
    get(_t, prop) {
      if (prop === 'withSuccessHandler') {
        return (fn) => { successFn = fn; return proxy; };
      }
      if (prop === 'withFailureHandler') {
        return (fn) => { failureFn = fn; return proxy; };
      }
      return (...args) => {
        if (typeof window.__NetState === 'object') window.__NetState.busy();

        // 1. Si estamos dentro del entorno nativo de Google Apps Script (HTML Service iframe)
        if (typeof google !== 'undefined' && google.script && google.script.run) {
          google.script.run
            .withSuccessHandler(res => {
              if (typeof window.__NetState === 'object') window.__NetState.idle();
              successFn(res);
            })
            .withFailureHandler(err => {
              if (typeof window.__NetState === 'object') window.__NetState.idle();
              failureFn(err);
            })[prop](...args);
        } else {
          // 2. Si estamos en GitHub Pages / Web externa, conectamos vía Fetch API
          fetch(GAS_API_URL, {
            method: "POST",
            redirect: "follow",
            headers: {
              "Content-Type": "text/plain;charset=utf-8"
            },
            body: JSON.stringify({
              functionName: prop,
              parameters: args
            })
          })
          .then(async res => {
            if (!res.ok) {
              // Si el servidor dice que la sesión ya no vale (ej. tras restaurar la base), se cierra la sesión.
              const cuerpo = await res.json().catch(() => null);
              const msg = (cuerpo && cuerpo.message) || '';
              if (/Sesión inválida o expirada/.test(msg)) cerrarSesion(true);
              throw new Error(msg || "HTTP error " + res.status);
            }
            return res.json();
          })
          .then(res => {
            if (typeof window.__NetState === 'object') window.__NetState.idle();
            if (res && res.status === 'error') {
              failureFn(new Error(res.message || 'Error en servidor'));
            } else {
              successFn(res && 'result' in res ? res.result : res);
            }
          })
          .catch(err => {
            if (typeof window.__NetState === 'object') window.__NetState.idle();
            failureFn(err);
          });
        }
        return proxy;
      };
    }
  });
  return proxy;
};

// ===== Datos del condominio (CONFIG/COMPANY) =====
// El frontend no guarda datos de ningún condominio: si no se pueden leer de
// Firebase se muestra UNKNOWN. Los textos quedan ocultos hasta saber cuáles son.
window.COMPANY = { NOMBRE: 'UNKNOWN', NOMBRE_CORTO: 'UNKNOWN', ICONO: '' };

function tituloApp(n) { return `${window.COMPANY.NOMBRE_CORTO} (${n})`; }

// Botón "Recibos Consolidados": abre la carpeta de Drive configurada en CONFIG/COMPANY/CARPETA_RECIBOS_URL.
function abrirCarpetaRecibos() {
  const url = String(window.COMPANY.CARPETA_RECIBOS_URL || '').trim();
  if (/^https:\/\//i.test(url)) {
    window.open(url, '_blank', 'noopener');
  } else {
    const aviso = '⚠️ Falta configurar la carpeta de recibos (CONFIG/COMPANY/CARPETA_RECIBOS_URL en Firebase).';
    if (window.toast) toast(aviso); else alert(aviso);
  }
}

function aplicarCompany(info) {
  if (!info || !info.NOMBRE_CORTO) return;
  window.COMPANY = { NOMBRE: info.NOMBRE || info.NOMBRE_CORTO, NOMBRE_CORTO: info.NOMBRE_CORTO, ICONO: info.ICONO || '', CARPETA_RECIBOS_URL: info.CARPETA_RECIBOS_URL || '' };
  const corto = window.COMPANY.NOMBRE_CORTO, icono = window.COMPANY.ICONO;
  const poner = (sel, txt) => document.querySelectorAll(sel).forEach(el => { el.textContent = txt; });
  poner('[data-company="icono"]', icono);
  poner('[data-company="corto"]', corto);
  poner('[data-company="marca"]', `${icono} ${corto}`.trim());
  poner('[data-company="modulo"]', `Contometros / ${corto}`);
  poner('[data-company="titulo-banco"]', `\u{1F310} AppWeb! ${corto}`);
  const m = document.title.match(/\(([^)]*)\)\s*$/);
  document.title = tituloApp(m ? m[1] : '-');
  const meta = document.getElementById('meta-apple-title');
  if (meta) meta.setAttribute('content', corto);
  const fav = document.getElementById('favicon-main');
  if (fav && icono) {
    const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128'><text y='1em' font-size='96'>" + icono + "</text></svg>";
    fav.href = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }
}

function iniCompany() {
  const revelar = () => document.documentElement.classList.add('company-listo');
  const desconocido = () => { if (window.COMPANY.NOMBRE_CORTO === 'UNKNOWN') aplicarCompany({ NOMBRE: 'UNKNOWN', NOMBRE_CORTO: 'UNKNOWN', ICONO: '' }); };
  let conCache = false;
  try {
    const c = JSON.parse(localStorage.getItem('COMPANY_INFO') || 'null');
    if (c && c.NOMBRE_CORTO) { aplicarCompany(c); conCache = true; }
  } catch (e) {}
  if (conCache) revelar();
  setTimeout(() => { desconocido(); revelar(); }, 5000);
  netRun()
    .withSuccessHandler(res => {
      if (res && res.ok) {
        aplicarCompany(res);
        try { localStorage.setItem('COMPANY_INFO', JSON.stringify({ NOMBRE: res.NOMBRE, NOMBRE_CORTO: res.NOMBRE_CORTO, ICONO: res.ICONO, CARPETA_RECIBOS_URL: res.CARPETA_RECIBOS_URL })); } catch (e) {}
      } else {
        desconocido();
      }
      revelar();
    })
    .withFailureHandler(() => { desconocido(); revelar(); })
    .getCompanyInfo();
}
iniCompany();

window.eventosCache = [];
window.norm = window.norm || (s => String(s ?? '').trim().toUpperCase());
window.DEPA_SET = window.DEPA_SET || new Set();
window.SERV_SET = window.SERV_SET || new Set();
window.LISTAS = window.LISTAS || { depaIds: [], servIds: [] };

// --- Sistema de Autenticación de Usuario + Revalidación de Token ---
// se ejecuta antes de realizar acciones sensibles (como eliminar registros, generar reportes o guardar movimientos).
function ensureAuthTokenBanco(){
  return new Promise((resolve, reject) => {
    const existing = (typeof getAuthToken === 'function')
      ? getAuthToken() : (sessionStorage.getItem('AUTH_TOKEN') || '');
    
    const pulseUser = (user) => {
      const u = user || '';
      if (typeof setAuthUser === 'function') setAuthUser(u);
      else sessionStorage.setItem('AUTH_USER', u);
    };

    const saveToken = (token) => {
      if (typeof setAuthToken === 'function') setAuthToken(token);
      else sessionStorage.setItem('AUTH_TOKEN', token);
      
      const expireTime = Date.now() + (7200 * 1000); // 2 horas (7200s)
      sessionStorage.setItem('AUTH_EXPIRE', expireTime.toString());
    };

    // 1) Si no hay token → redirigir al formulario de login en pantalla
    const promptLogin = () => {
      clearAuth();
      const loginScreen = document.getElementById("login-screen");
      // Transición de interfaz hacia la pantalla de acceso
      if (loginScreen) loginScreen.style.display = "flex";
      return reject(new Error('session_required'));
    };
    if (!existing) return promptLogin();

    // 2) Hay token → revalidar con el backend
    netRun()
      .withSuccessHandler(res => {
        if (res && res.ok) {
          if (res.user) pulseUser(res.user);
          resolve(existing);
          return;
        }
        clearAuth();
        promptLogin();
      })
      .withFailureHandler(_ => {
        clearAuth();
        promptLogin();
      })
      .api_auth_check(existing);
  });
}

// --- Utilidades Generales de Interfaz ---
const $$  = s => document.querySelector(s);
const $$$ = s => Array.from(document.querySelectorAll(s));
window.$$ = $$;
window.$$$ = $$$;

function escapeHTML(x){
    return String(x)
      .replace(/&/g,'&amp;')
      .replace(/</g,'&lt;')
      .replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;')
      .replace(/'/g,'&#39;');
}

function toast(msg){
    const t = $$('#toast');
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(()=> t.classList.remove('show'), 4000);
}
  
// =========================================================================
// 1. ELIMINAR ÚLTIMO REGISTRO EN BANCO
// =========================================================================
document.getElementById('banco-eliminar')?.addEventListener('click', async () => {
  const btn = document.getElementById('banco-eliminar');
  if (!btn) return;

  const oldText = btn.textContent;
  const restore = () => {
    btn.disabled = false;
    btn.textContent = oldText;
    btn.removeAttribute("style");
    btn.className = "btn-redd";
  };

  const notificar = (msg) => {
    if (window.toast) window.toast(msg);
    else alert(msg);
  };

  try {
    // A) Autenticación
    let token = null;
    try { token = await ensureAuthTokenBanco(); } catch { token = null; }
    if (!token) {
      restore();
      return;
    }

    // B) Estado de carga visual
    btn.disabled = true;
    btn.textContent = '⏳ Procesando...';
    btn.style.color = '#000';
    btn.style.background = '#FAD775';

    // C) Preparar eliminación en Backend
    netRun()
      .withSuccessHandler(async (res) => {
        // Alerta explícita del servidor
        if (res?.alert) {
          alert(res.alert);
          restore();
          return;
        }

        // Requiere código de confirmación
        if (res?.needCode) {
          btn.textContent = '⏳ Validando Código...';
          const ok = await pedirCodigoCliente(res.mensaje, res.code, res.maxAttempts || 3);
          if (!ok) {
            restore();
            return;
          }

          // Confirmación definitiva
          netRun()
            .withSuccessHandler((r2) => {
              if (r2?.ok) {
                notificar('✅ Registro eliminado correctamente.');
                document.getElementById('recibos-refresh')?.click();
                document.getElementById("servicios-refresh")?.click();
                if (typeof reloadPage === 'function') reloadPage();
              } else {
                notificar(r2?.error || '⛔ No se pudo eliminar el Registro.');
              }
              restore();
            })
            .withFailureHandler((err) => {
              notificar('❌ Error al confirmar: ' + (err?.message || String(err)));
              restore();
            })
            .deleteRow({ 
              confirmed: true, 
              authToken: token,
              userAuth: window.usuarioActivo(),
              codeUsed: res.code 
            });
          return;
        }

        // Eliminación directa
        if (res?.ok) {
          notificar('✅ Registro eliminado correctamente.');
          document.getElementById('recibos-refresh')?.click();
          if (typeof reloadPage === 'function') reloadPage();
        } else { 
          notificar(res?.error || '⛔ No se pudo eliminar el Registro.');
        } 
        restore();
      })
      .withFailureHandler((err) => {
        notificar('❌ Error al preparar eliminación: ' + (err?.message || String(err)));
        restore();
      })
      .api_banco_delete_prepare({ authToken: token, userAuth: window.usuarioActivo() });

  } catch (e) {
    console.error('Error al Eliminar:', e);
    notificar('⚠️ Error al realizar esta acción.');
    restore();
  }
});

// =========================================================================
// 2. SETEAR METROS CÚBICOS (M3) EN BANCO
// =========================================================================
document.getElementById('btn-m3')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-m3');
  if (!btn) return;

  const restore = () => {
    btn.disabled = false;
    btn.textContent = btn.dataset._old || 'M3';
    btn.style.removeProperty('background');
    btn.style.removeProperty('color');
  };

  try {
    // A) Capturar el valor PRIMERO (evita bloquear la UI antes del prompt)
    const raw = prompt('Ingrese los m3 indicados en el Recibo:');
    if (raw == null) return; // Usuario canceló

    const s = String(raw).trim().replace(/\s/g, '');
    const num = Number(s.replace(/,/g, ''));
    if (!isFinite(num)) {
      alert('Valor inválido. Ingrese un número (ej.: 1234.56 o 1,234.56).');
      return;
    }

    // B) Si el valor es válido, activamos el estado visual de carga
    btn.dataset._old = btn.textContent;
    btn.disabled = true;
    btn.style.background = '#FAD775';
    btn.style.color = '#000';
    btn.textContent = '⏳ Solicitando…';

    // C) Pintar celda localmente inmediatamente
    const formatted = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(num);

    if (typeof uiPaintCell === 'function') {
      uiPaintCell({
        row: bancoFilaM3() || 6, col: 16, text: formatted,
        color: '#333333', bg: '#AAAAAA', align: 'center', radius: 8
      });
    }

    // D) Enviar al backend
    netRun()
      .withSuccessHandler((res) => {
        if (res && res.ok) {
          if (window.toast) toast("✅ m3 REGISTRADO");
        } else {
          alert('Error: ' + (res?.error || 'No se pudo registrar m3'));
        }
        restore();
      })
      .withFailureHandler(err => {
        alert('Error al guardar M3: ' + (err?.message || String(err)));
        restore();
      })
      .api_banco_setM3({ value: num, userAuth: window.usuarioActivo(), authToken: getAuthToken() });

  } catch (e) {
    console.error('Error en M3:', e);
    if (window.toast) toast("⚠️ Error al realizar esta acción (⛔)");
    alert(e);
    restore();
  }
});
      
// ABRE FORMULARIO LECTURAS DESDE CONTOMETROS
// CARGA PERIODO EN BANCO
// =========================================================================
// 1. CONSULTA DE PERIODO ESPECÍFICO
// =========================================================================
async function refreshBanco() {
  const btn  = document.getElementById('banco-buscar');
  const mSel = document.getElementById('banco-month');
  const ySel = document.getElementById('banco-year');
  
  const month = Number(mSel?.value);
  const year  = Number(ySel?.value);

  const restore = () => {
    if (!btn) return;
    btn.disabled = false;
    btn.textContent = btn.dataset._old || '📅 Ver Periodo';
    btn.removeAttribute('style');
    btn.className = 'btn-orange';
  };

  const setWorking = () => {
    if (!btn) return;
    btn.dataset._old = btn.textContent;
    btn.disabled = true;
    btn.style.background = '#FAD775';
    btn.style.color = '#000';
    btn.textContent = '⏳Actualizando...';
  };

  try {
    // A) Validar selección antes de deshabilitar
    if (!month || !year || Number.isNaN(month) || Number.isNaN(year)) {
      if (window.toast) toast("⚠️ Seleccione mes y año válidos");
      else alert('Seleccione mes y año válidos.');
      return;
    }

    setWorking();

    // B) Ejecución de petición al backend
    if (typeof netRun === 'function') {
      const user = window.usuarioActivo();

      netRun()
        .withSuccessHandler((data) => {
          try {
            banco_renderStyled(data);
          } catch(e) {
            console.error("Error al renderizar:", e);
          } finally {
            restore();
          }
        })
        .withFailureHandler((err) => {
          console.error("Error en servidor:", err);
          restore();
          if (window.toast) toast("🔴 Error al cargar periodo");
        })
        .api_banco_getDashboardData({ year, month, userAuth: user, authToken: getAuthToken() }); // 👈 Punto y coma asegurado
    } else {
      console.error("🔴 netRun no está disponible");
      restore();
    }
  } catch (e) {
    alert('⚠️ Error al Seleccionar Periodo: ' + e);
    restore();
  }
}

// =========================================================================
// 2. RECARGAR/ACTUALIZAR DATOS DEL PERIODO ACTUAL
// =========================================================================
function reloadPage() {
  const btn  = document.getElementById('banco-refresh');
  const mSel = document.getElementById('banco-month');
  const ySel = document.getElementById('banco-year');

  const restore = () => {
    if (!btn) return;
    btn.disabled = false;
    btn.textContent = btn.dataset._old || '🔄 Actualizar';
    btn.removeAttribute('style');
    btn.className = 'btn-blue';
  };

  if (btn) {
    btn.dataset._old = btn.textContent;
    btn.disabled = true;
    btn.style.background = '#FAD775';
    btn.style.color = '#000';
    btn.textContent = '⏳Espere...';
  }

  const month = Number(mSel?.value);
  const year  = Number(ySel?.value);
  const user  = window.usuarioActivo();

  netRun()
    .withSuccessHandler((data) => {
      try { 
        if (data && (data.ok === false || data.error)) {
          if (window.toast) toast("🔴 " + (data.error || "Error al actualizar"));
        } else {
          banco_renderStyled(data); 
        }
      } catch(e) {
        console.error("Error al renderizar:", e);
      } finally { 
        restore(); 
      }
    })
    .withFailureHandler((err) => {
      console.error("Error en servidor:", err);
      restore();
      if (window.toast) toast("🔴 Error al conectar con el servidor");
    })
    .api_banco_getDashboardData({ year, month, userAuth: user, authToken: getAuthToken() });
}

// Rellenar combos e iniciar carga del mes en curso
// RECARGA RECIBOS  
function reloadRecibos() {
  const btn = document.getElementById('recibos-refresh');
  if (!btn) return;

  if (!btn.dataset._old) btn.dataset._old = btn.textContent;
  btn.disabled = true;
  btn.style.background = '#FAD775';
  btn.style.color = '#000';
  btn.textContent = '⏳Actualizando...';

  const restore = () => {
    btn.disabled = false;
    btn.textContent = btn.dataset._old || '🔄 Actualizar';
    btn.removeAttribute('style');
    btn.className = 'btn-blue';
  };

  setupRecibos(() => {
    restore();
  });
}

function pedirCodigoCliente(mensaje, code, maxAttempts){
  const intentosMax = Math.max(1, Number(maxAttempts) || 1);
  const promptMsg = (mensaje ? mensaje + '\n\n' : '') +
    '🔒 Código de validación: ' + String(code) + '\n' +
    'Introduzca el Código Para Validar esta Operación:';
  for (let i = 0; i < intentosMax; i++){
    const ingreso = window.prompt(promptMsg, '');
    if (ingreso === null){
      if (window.toast) toast("⚠️ Operación cancelada (🛑)");
      return false;
    }
    if (String(ingreso).trim() === String(code)){
      return true;
    }
    const restantes = intentosMax - i - 1;
    if (restantes > 0){
      window.alert(`⛔ Código incorrecto. Intentos restantes: ${restantes}`);
    } else {
      if (window.toast) toast("⚠️ Maximo de intentos Permitidos. Operación cancelada (🛑)");
    }
  }
  return false;
}
// ==========================
// Router con carga perezosa
// ==========================
function setupRouter(){
  const side = $$('.sidebar');
  if (!side) return;

  // banderas de inicialización por vista (una vez) – compatible (sin ||=)
  const loaded = (window.__viewsLoaded = window.__viewsLoaded || {
    banco:false, deudas:false, lecturas:false, consultas:false, recibo:false, comunal: false, servicios: false, eventos: false
  });

  function ensureInit(view) {
    try {  /*carga de modulos al ingresar por primera vez*/
      if (view === 'banco' && !loaded.banco) { loaded.banco = true; setupBanco?.(); }
      if (view === 'consultas') { setupConsultasSelect(); }
      
      // ✅ Cierre de llaves corregido
      if (view === 'eventos') { cargarEventosLogger(); }
    } catch (e) { 
      console.error('[setupRouter] init error:', e); 
    }
  }
  // Navegación principal del Sidebar
  side.addEventListener('click', async e => {
    const a = e.target.closest('a[data-view]');
    if (!a) return;
    const v = a.getAttribute('data-view');
    // --- CAMBIO VISUAL DE VISTA ---
    $$$('.sidebar a').forEach(x => x.classList.remove('active'));
    a.classList.add('active');
    $$$('.view').forEach(sec => sec.classList.remove('show'));
    const sec = $$('#view-' + v);
    if (sec) sec.classList.add('show');
    ensureInit(v);
  });

  // Inicializar la vista activa por defecto al cargar la app
  const current = side.querySelector('a.active')?.getAttribute('data-view');
  if (current) ensureInit(current);
}

function setupFullscreen(){
  const btn = $$('#btnFull');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    try{
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    }catch(e){}
  });
}

// Sidebar en móvil/touch: no hay :hover, así que el botón ☰ despliega/oculta
// el panel (mismo mecanismo de grid que usa el hover en desktop).
function setupMobileSidebar(){
  const btn = $$('#btnMenu');
  const appEl = $$('.app');
  const side = $$('.sidebar');
  if (!btn || !appEl || !side) return;

  function closeSidebar(){
    appEl.classList.remove('sidebar-open');
    btn.setAttribute('aria-expanded', 'false');
  }
  function toggleSidebar(){
    const open = appEl.classList.toggle('sidebar-open');
    btn.setAttribute('aria-expanded', String(open));
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleSidebar();
  });

  // Al elegir una vista del menú, se cierra para liberar el área de trabajo.
  side.addEventListener('click', (e) => {
    if (e.target.closest('a[data-view]')) closeSidebar();
  });

  // Tocar fuera del sidebar/botón también lo cierra.
  document.addEventListener('click', (e) => {
    if (!appEl.classList.contains('sidebar-open')) return;
    if (side.contains(e.target) || btn.contains(e.target)) return;
    closeSidebar();
  });
}
// ====== Badge de estado servidor y User Logg ======
function getUserTag(){
  const user = sessionStorage.getItem('AUTH_USER') || 'unknonw';
  return '🧑-> ' + (user);
}
//función auxiliar para calcular el tiempo restante en formato MM:SS u HH:MM
function getTokenRemainingTime() {
  const expireStr = sessionStorage.getItem('AUTH_EXPIRE');
  if (!sessionStorage.getItem('AUTH_TOKEN') || !expireStr) return '00:00';
  const remainingMs = Number(expireStr) - Date.now();
  if (remainingMs <= 0) return '⛔Expired';
  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  // Si le queda más de una hora, mostramos formato H:MM:SS
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }
  // Si queda menos de una hora, formato estándar MM:SS
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

function statusLabel(state) {
  // 🛡️ Sincronización Maestra: Leemos la variable global 'prev' de tu sistema
  const estadoRealSistema = (typeof prev !== 'undefined') ? prev : state;
  // Forzamos los textos exactos que usa tu HTML y tus estilos CSS
  const base = (estadoRealSistema === 'BUSY') ? 'BUSY · Working' : 'IDLE -> OnLine';
  const timeRemaining = getTokenRemainingTime();
  return `${base} \u00A0 ${getUserTag()} \u00A0 ⏱️TimeSession-> ${timeRemaining}`;
}

window.getUserTag = getUserTag;
window.statusLabel = statusLabel;

// === Mini monitor de red + wrapper drop-in ===
let inflight = 0, prev = 'IDLE';

function setState(next){
  if (next === prev) return;
  prev = next;
    document.dispatchEvent(new CustomEvent('NET_STATE_CHANGED', { detail:{ state: next } })); // ✅
  // 1) Pill simple: #netStatePill
  const pill = document.getElementById('netStatePill');
  if (pill){
    const label = statusLabel(next);
    pill.textContent = label;
    pill.classList.toggle('busy', next === 'BUSY');
    pill.classList.toggle('idle', next === 'IDLE');
  }
  // 2) Badge anterior: #srvStatus (opcional)
  const srv = document.getElementById('srvStatus');
  if (srv){
    srv.classList.remove('srv-busy','srv-idle');
    srv.classList.add(next === 'BUSY' ? 'srv-busy' : 'srv-idle');
    const t = srv.querySelector('.txt');
    if (t) t.textContent = statusLabel(next);
  }
}
const Net = {
  busy(){ if (++inflight === 1) setState('BUSY'); },
  idle(){ if (inflight > 0 && --inflight === 0) setState('IDLE'); },
  getState(){ return prev; } 
};
window.__NetState = Net;

document.addEventListener('NET_STATE_CHANGED', (e) => {
    const el = document.getElementById('srvStatus');
    if (!el) return;
    const s = e.detail?.state;
    el.className = 'srv-badge ' + (s === 'BUSY' ? 'srv-busy' : 'srv-idle');
    const t = el.querySelector('.txt');
    if (t) t.textContent = statusLabel(s);
  }); 

  // DEMO lecturas (utilidades de tabla simple)
  function renderTable({headers, rows}){
    const tbl = $$('#tabla');
    if (!tbl) return;
    if (!headers || !headers.length){
      tbl.innerHTML = '<thead><tr><th>Sin datos</th></tr></thead>';
      return;
    }
    const thead = '<thead><tr>' + headers.map(h => `<th>${escapeHTML(h)}</th>`).join('') + '</tr></thead>';
    const tbody = '<tbody>' + rows.map(r =>
      `<tr>${r.map(c => `<td>${c == null ? '' : escapeHTML(c)}</td>`).join('')}</tr>`
    ).join('') + '</tbody>';
    tbl.innerHTML = thead + tbody;
    const k1=$$('#kpi-registros'), k2=$$('#kpi-actualizado'), k3=$$('#kpi-estado');
    if (k1) k1.textContent = rows.length.toLocaleString();
    if (k2) k2.textContent = new Date().toLocaleString();
    if (k3) k3.textContent = 'OK';
  }

  function cargarTabla(){
    netRun()
    .withSuccessHandler(renderTable)
    .withFailureHandler(err => toast('Error: ' + (err?.message || err)))
    .getTabla();
  }
  function setupSearch(){
    const inp = $$('#buscar');
    if (!inp) return;
    inp.addEventListener('input', e => {
      const q = e.target.value.toLowerCase();
      $$$('#tabla tbody tr').forEach(tr => {
        tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    });
  }

  // Abre el formulario Contómetros en el modal-iframe
  function setupContometros(){
    // evita registrarlo dos veces si tu init corre más de una vez
    if (window.__setupContometrosReady) return;
    window.__setupContometrosReady = true;

    const btnNuevo = $$('#btnNuevo');
    const dlg      = $$('#dlgContometros');
    const iframe   = $$('#frmContometros');
    const btnClose = $$('#btnFormClose');
    if (!btnNuevo || !dlg || !iframe) return;

    // URL base desde GAS (via doGet) o constante
    const base = (window.FORM_CONTOMETROS_URL)
      || (window.WEBAPP_BASE ? (window.WEBAPP_BASE + '?page=contometros') : null);

    // Helper para armar URL con cache-buster seguro
    const buildFormUrl = () => {
      if (!base) return null;
      const u = new URL(base, window.location.href);
      u.searchParams.set('ts', Date.now().toString()); // bust cache
      return u.toString();
    };

    // (opcional) spinner / estado
    const showLoading = () => { iframe.style.opacity = '0'; };
    const hideLoading = () => { iframe.style.opacity = '1'; };

    iframe.addEventListener('load', hideLoading);

    // 💎 PROTEGIDO: Volvemos el listener asíncrono para evaluar las credenciales primero
    btnNuevo.addEventListener('click', async () => {
      // 3. FLUJO AUTORIZADO: Si pasó la firma, recién monta el formulario
      const url = buildFormUrl();
      if (!url){ toast('URL del formulario no disponible'); return; }
      
      // Pequeña pausa opcional de 400ms para que se lea el toast centrado antes del modal
      setTimeout(() => {
        showLoading();
        iframe.src = 'about:blank'; 
        dlg.showModal();
        requestAnimationFrame(() => { iframe.src = url; });
      }, 400);
    });

    btnClose?.addEventListener('click', () => dlg.close());
  }

  function setupSync(){
    const btn = $$('#btnSync');
    if (!btn) return;
    btn?.addEventListener('click', cargarTabla);
  }

/* =========================
  BANCO
  ========================= */
const BANCO_HIDDEN_COLS = [8, 9, 10];      // I, J, K ocultas
const BANCO_RIGHT_START = 11;              // L
const BANCO_RIGHT_HEAD_OMIT_ROWS = 2;      // omitir filas 1 y 2 SOLO en L:P
const BANCO_BODY_MERGES = [{ from: 1, to: 4, headerText: 'DESCRIPCIÓN', join: ' ' }]; // B..E combinadas

const BANCO_CENTER_COLS = new Set([7, 11, 12, 14]); // H, L, M, O centradas
const GAP_COLOR = '#566998'; // color del carril separador
const SEP_GAP = 55; // ancho de la “barra” separadora

// paleta zebra
const ZEBRA_LEFT_A  = '#0c1526';
const ZEBRA_LEFT_B  = '#0f1b31';
const ZEBRA_RIGHT_A = '#0c1526';
const ZEBRA_RIGHT_B = '#0f1b31';

// borde sutil en bloque derecho
const RIGHT_BORDER = 'rgba(255,255,255,.08)';
window.uiPaintCell = uiPaintCell;

function findMerge(col){
  return BANCO_BODY_MERGES.find(m => col >= m.from && col <= m.to);
}

function buildColGroup(widths){
  if (!widths || !widths.length) return '';
  const cols = [];
  for (let i = 0; i < widths.length; i++){
    if (BANCO_HIDDEN_COLS.includes(i)) continue;        // oculta I,J,K
    if (i === BANCO_RIGHT_START){
      cols.push(`<col class="gap-col" style="width:${SEP_GAP}px">`);
    }
    const px = Math.max(40, Number(widths[i]) || 80);
    cols.push(`<col style="width:${px}px">`);
  }
  return '<colgroup>' + cols.join('') + '</colgroup>';
}

function applyMergesToMatrix(mat, merges){
  const H = mat.length; if (!H) return;
  (merges||[]).forEach(m=>{
    for (let r=m.row; r<m.row+m.rowSpan; r++){
      for (let c=m.col; c<m.col+m.colSpan; c++){
        if (r===m.row && c===m.col) continue;
        if (mat[r] && mat[r][c] != null) mat[r][c] = null;
      }
    }
  });
}

const tbBanco = document.getElementById('tabla-banco');
if (tbBanco) {
  tbBanco.setAttribute('aria-busy','true');
  tbBanco.innerHTML = `
  <tbody>
    <tr>
      <td colspan="100" class="loading-cell"
          style="padding:15px;font-size:18px;font-weight:600;display:flex;align-items:center;gap:8px;">
        <i class="fa-solid fa-hourglass-half fa-spin" aria-hidden="true"></i>
        <span class="tit-value">Cargando Información…</span>
      </td>
    </tr>
  </tbody>`;
}
// FUNCION PRINCIPAL DE CARGA DE ESTILOS A DATABANK
function banco_renderStyled(payload) {
  const tbl = document.getElementById('tabla-banco');
  try {
    const { data, kpis, header } = payload || {};
    if (!tbl || !data?.headers) return;

    const rawHeader = header?.values || [];
    const headers = data.headers || [];

    // ===== 1. DETECCIÓN DE ESTILO SEGÚN PERIODO =====
    const valG1 = rawHeader[0]?.[6] || '';
    let fila3Bg = '#000000';
    let fila3Color = '#ffffff';

    if (header?.esMesActual === false) {
      fila3Bg = '#F4BE3F';
      fila3Color = '#000000';
    } else if (header?.esMesActual === undefined && valG1) {
      const now = new Date();
      const mesesEsp = { enero:1, febrero:2, marzo:3, abril:4, mayo:5, junio:6, julio:7, agosto:8, septiembre:9, octubre:10, noviembre:11, diciembre:12 };
      const tokens = valG1.split(/\s+/);
      const m = mesesEsp[tokens[0]?.toLowerCase()] || parseInt(valG1.split('/')[0], 10) || 0;
      const y = parseInt(tokens[1] || valG1.split('/')[1], 10) || 0;
      
      if (m > 0 && y > 0 && (m !== (now.getMonth() + 1) || y !== now.getFullYear())) {
        fila3Bg = '#D7C567';
        fila3Color = '#000000';
      }
    }

    // ===== 2. BUILD THEAD =====
    let headHtml = '<thead class="sheet-head">';
    
    // FILA 1
    headHtml += `<tr class="row1">
      <th class="head-r1-a">${escapeHTML(rawHeader[0]?.[0] || '')}</th>
      <th colspan="5" class="align-center head-r1-b">${escapeHTML(rawHeader[0]?.[1] || '')}</th>
      <th colspan="2" class="align-center head-r1-b">${escapeHTML(valG1)}</th>`;
    for (let c = 8; c < 18; c++) {
      if (BANCO_HIDDEN_COLS.includes(c)) continue;
      if (c === BANCO_RIGHT_START) headHtml += `<th class="gap-cell" aria-hidden="true"></th>`;
      headHtml += `<th class="head-empty-cell"></th>`;
    }
    headHtml += '</tr>';

    // FILA 2
    headHtml += `<tr class="row2">
      <th class="align-center head-r2-title">${escapeHTML(rawHeader[1]?.[0] || '')}</th>
      <th colspan="5" class="align-center head-r2-subtitle">${escapeHTML(rawHeader[1]?.[1] || '')}</th>
      <th class="align-center head-r2-title">${escapeHTML(rawHeader[1]?.[6] || '')}</th>
      <th class="align-center head-r2-title">${escapeHTML(rawHeader[1]?.[7] || '')}</th>`;
    for (let c = 8; c < 18; c++) {
      if (BANCO_HIDDEN_COLS.includes(c)) continue;
      if (c === BANCO_RIGHT_START) headHtml += `<th class="gap-cell" aria-hidden="true"></th>`;
      headHtml += `<th class="head-empty-cell"></th>`;
    }
    headHtml += '</tr>';

    // FILA 3
    headHtml += `<tr class="row3">
      <th colspan="8" class="align-center head-r3-main" style="background:${fila3Bg}; color:${fila3Color};">${escapeHTML(headers[0] || '')}</th>`;
    
    let colVisualIdx = 8;
    for (let c = 8; c < 18; c++) {
      if (BANCO_HIDDEN_COLS.includes(c)) continue;
      if (c === BANCO_RIGHT_START) headHtml += `<th class="gap-cell head-gap-black" aria-hidden="true"></th>`;

      if (colVisualIdx === 8) {
        headHtml += `<th class="align-center head-block-pmes">P.Mes</th>`;
        colVisualIdx += 1;
      } else if (colVisualIdx === 9) {
        headHtml += `<th colspan="3" class="align-center head-block-pagos">REGISTRO DE PAGOS</th>`;
        colVisualIdx += 3;
      } else if (colVisualIdx === 12) {
        headHtml += `<th class="align-center head-block-dots">...</th>`;
        colVisualIdx += 1;
      } else if (colVisualIdx === 13) {
        headHtml += `<th colspan="2" class="align-center head-block-servicios">PAGO DE SERVICIOS</th>`;
        colVisualIdx += 2;
      } else {
        headHtml += `<th class="align-center head-block-empty"></th>`;
        colVisualIdx += 1;
      }
    }
    headHtml += '</tr></thead>';

    // ===== 3. BUILD TBODY =====
    const rows = data?.rows || [];
    let bodyHtml = '<tbody>';
    const hasFindMerge = typeof findMerge === 'function';
    const hasNorm = typeof norm === 'function';
    const servSet = window.SERV_SET || new Set();
    const depaSet = window.DEPA_SET || new Set();
    const hasServSet = servSet && servSet.size > 0;
    const hasDepaSet = depaSet && depaSet.size > 0;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const isAlt = (i % 2) === 1;
      bodyHtml += '<tr>';

      for (let j = 0; j < r.length; j++) {
        if (BANCO_HIDDEN_COLS.includes(j)) continue;
        const isTail = j >= (r.length - 2);

        if (j === BANCO_RIGHT_START) {
          bodyHtml += `<td class="gap-cell" aria-hidden="true"><div class="gap-fill" style="background:${GAP_COLOR}"></div></td>`;
        }

        if (hasFindMerge) {
          const m = findMerge(j);
          if (m && j === m.from) {
            const mergedText = r.slice(m.from, m.to + 1).filter(Boolean).join(m.join || ' ');
            const bgBase = isTail ? 'transparent' : (m.from <= 7 ? (isAlt ? ZEBRA_LEFT_B : ZEBRA_LEFT_A) : (isAlt ? ZEBRA_RIGHT_B : ZEBRA_RIGHT_A));
            const borders = (m.from >= BANCO_RIGHT_START && !isTail) ? `border:1px solid ${RIGHT_BORDER};` : 'border:0;';
            bodyHtml += `<td class="align-left" colspan="${m.to - m.from + 1}" style="background:${bgBase};${borders}">${escapeHTML(mergedText)}</td>`;
            j = m.to;
            continue;
          }
        }

        const raw = r[j];
        const s = String(raw ?? '');
        const isNum = /^-?\d[\d.,]*$/.test(s);
        const isDate = /^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/.test(s);
        let cls = BANCO_CENTER_COLS.has(j) ? 'align-center' : (isNum ? 'align-right' : (isDate ? 'align-center' : 'align-left'));

        // Formato específico Columna F (5), Columna G (6) y H (7)
        if (j === 5) {
          cls += ' col-f';
        } else if (j === 6) {
          cls += ' col-g';
          const isSaldo = /SALDO/i.test(String(r[7] ?? ''));
          const n = parseFloat(s.replace(/[^\d.-]/g, ''));
          cls += isSaldo ? ' txt-blue' : ((!isNaN(n) && n < 0) ? ' neg' : ' pos');
        } else if (j === 7) {
          cls += ' col-h txt-boldd';
          const textH = hasNorm ? norm(raw) : s.trim().toUpperCase();
          const prevN = parseFloat(String(r[6] ?? '').replace(/[^\d.-]/g, ''));
        
          if (/SALDO/i.test(s)) cls += ' txt-blue';
          else if (hasServSet && servSet.has(textH)) cls += ' serv';
          else if (!isNaN(prevN) && prevN < 0) cls += ' gast';
          else if (!isNaN(prevN) && prevN > 0 && !(hasDepaSet && depaSet.has(textH))) cls += ' entris';
        }

        const bgBase = isTail ? 'transparent' : (j <= 7 ? (isAlt ? ZEBRA_LEFT_B : ZEBRA_LEFT_A) : (isAlt ? ZEBRA_RIGHT_B : ZEBRA_RIGHT_A));
        const borders = (j >= BANCO_RIGHT_START && !isTail) ? `border:1px solid ${RIGHT_BORDER};` : 'border:0;';

        // Estilos condicionales panel derecho mediante clases CSS
        const limiteDepas = (window.LISTAS?.depaIds?.length) || rows.length;
        if (i < limiteDepas) {
          const n = parseFloat(s.replace(/[^\d.-]/g, ''));
          if (j === BANCO_RIGHT_START && !isNaN(n)) {
            cls += (n === 0) ? ' kpi-orange' : (n === 1) ? ' kpi-green' : (n > 1) ? ' kpi-blue' : '';
          } else if (j === BANCO_RIGHT_START + 1) {
            cls += ' kpi-accent';
          } else if (j === BANCO_RIGHT_START + 4) {
            cls += ' kpi-brown';
          }
        }
        const bgFinal = (j >= BANCO_RIGHT_START) ? 'transparent' : bgBase;  // CORRECION
        bodyHtml += `<td class="${cls}" style="background:${bgFinal};${borders}">${raw == null ? '' : escapeHTML(raw)}</td>`; 
      }
      bodyHtml += '</tr>';
    }
    bodyHtml += '</tbody>';

    // ===== 4. ENSAMBLADO E INYECCIÓN ÚNICA =====
    tbl.classList.add('sheet-table', 'banco-table');
    const generatedWidths = Array(18).fill(100);
    generatedWidths[0] = 30; generatedWidths[4] = 5; generatedWidths[5] = 5;
    generatedWidths[10] = 35; generatedWidths[11] = 62; generatedWidths[12] = 64;
    generatedWidths[13] = 70; generatedWidths[14] = 63; generatedWidths[15] = 40; generatedWidths[16] = 40;

    tbl.innerHTML = (typeof buildColGroup === 'function' ? buildColGroup(generatedWidths) : '') + headHtml + bodyHtml;

    // ===== 5. INTERACTIVIDAD Y KPIS =====
    pintarPanelServiciosBanco();

    const kMov = document.getElementById('banco-kpi-mov');
    const kMon = document.getElementById('banco-kpi-monto');
    if (kMov) kMov.textContent = (kpis?.totalMov || 0).toLocaleString('es-PE');
    if (kMon) kMon.textContent = (kpis?.totalMonto || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  } catch (err) {
    console.error('[BANCO] render error:', err?.stack || err);
    alert('Error render Banco: ' + (err?.message || err));
  } finally {
    document.getElementById('tabla-banco')?.removeAttribute('aria-busy');
  }
}

// fetchers + init
function banco_loadOptions(cb){
  netRun()
    .withSuccessHandler(cb)
    .withFailureHandler(err => toast('Error Opciones Banco: ' + (err?.message || err)))
    .api_banco_getOptions();
}

function banco_loadStyled(params, cb){
  netRun()
    .withSuccessHandler(cb)
    .withFailureHandler(err => toast('Error Banco Estilos: ' + (err?.message || err)))
    .api_banco_getDashboardData({ ...(params || {}), authToken: getAuthToken() });
}

function setupBanco(){
  const selM = document.getElementById('banco-month');
  const selY = document.getElementById('banco-year');
  const btnR = document.getElementById('banco-buscar');
  if (!selM || !selY) return;

  banco_loadOptions(opts => {
    selM.innerHTML = (opts.months||[]).map(m => `<option value="${m.n}">${m.name}</option>`).join('');
    selY.innerHTML = (opts.years||[]).map(y => `<option value="${y}">${y}</option>`).join('');
    if (opts.current){
      if (String(opts.current.month)) selM.value = String(opts.current.month);
      if (String(opts.current.year))  selY.value = String(opts.current.year);
    }
    banco_loadStyled({ year:Number(selY.value), month:Number(selM.value) }, banco_renderStyled);
  });
}

// --- Helpers de columnas visibles (respetan colSpan) ---
const BANCO_COLOR_SERVICIO = {
  'ADMIN': '#995924', 'ANDINOS': '#D36FC1', 'LUZ-BCI': '#688E87', 'LUZ-SG': '#F4BE3F',
  'LUZ1': '#688E87', 'LUZ2': '#F4BE3F', 'SEDAPAL': '#4258FF',
  'PISCINAS': '#2EC4D6', 'JARDINES': '#5FAF4A'
};

function bancoNombreServicioFila(tr) {
  const td = tr ? _getCellByVisIndex(tr, 15) : null;
  return String(td?.textContent || '').trim().toUpperCase();
}

function bancoFilaM3() {
  const body = document.getElementById('tabla-banco')?.tBodies?.[0];
  if (!body) return 0;
  for (let r = 1; r <= body.rows.length; r++) {
    const nombre = bancoNombreServicioFila(body.rows[r - 1]);
    if (nombre === 'FALTA:') return 0;
    if (nombre.startsWith('M3')) return r;
  }
  return 0;
}

function pintarPanelServiciosBanco() {
  if (typeof uiPaintCell !== 'function') return;
  const body = document.getElementById('tabla-banco')?.tBodies?.[0];
  if (!body) return;
  for (let r = 1; r <= body.rows.length; r++) {
    const nombre = bancoNombreServicioFila(body.rows[r - 1]);
    if (!nombre) continue;
    if (nombre === 'FALTA:') {
      uiPaintCell({ row: r, col: 15, color: '#989D9C', bg: '#970C1D', align: 'center', radius: 8 });
      break;
    }
    if (nombre.startsWith('M3')) {
      uiPaintCell({ row: r, col: 16, color: '#333333', bg: '#AAAAAA', align: 'center', radius: 8 });
    } else {
      uiPaintCell({ row: r, col: 15, color: BANCO_COLOR_SERVICIO[nombre] || '#CBD5E1', align: 'center' });
    }
  }
}

function _getCellByVisIndex(tr, visCol1){
  let acc = 0;
  for (const td of tr.cells){
    const span = td.colSpan || 1;
    const start = acc + 1;
    const end   = acc + span;
    if (visCol1 >= start && visCol1 <= end) return td;
    acc = end;
  }
  return null;
}

// Pinta/edita una celda existente por índice de COLUMNA VISIBLE (1-based)
function uiPaintCell(opt){
  const {
    tableId='tabla-banco', section='tbody', row=1, col=1, rowSpan=1, colSpan=1,
    text, bg, color, align, bold=true, border, radius, padding
  } = opt || {};
  const tbl = document.getElementById(tableId);
  if (!tbl) return;
  const sec = section==='thead' ? tbl.tHead :section==='tfoot' ? tbl.tFoot  :(tbl.tBodies && tbl.tBodies[0]) || null;
  if (!sec) return;
  const tr = sec.rows[row-1];
  if (!tr) return;
  const cell = _getCellByVisIndex(tr, col);
  if (!cell) return;

  if (text   !== undefined) cell.textContent = text;
  if (bg     !== undefined) cell.style.background = bg;
  if (color  !== undefined) cell.style.color = color;
  if (align  !== undefined) cell.style.textAlign = align;
  if (bold   !== undefined) cell.style.fontWeight = bold ? '700' : '400';
  if (border !== undefined) cell.style.border = border;
  if (radius !== undefined) cell.style.borderRadius = (radius|0)+'px';
  if (padding!== undefined) cell.style.padding = padding;
  if (rowSpan && rowSpan > 1) cell.rowSpan = rowSpan;
  if (colSpan && colSpan > 1) cell.colSpan = colSpan;
}

/// seccion Registro
function setupBancoFormModal(){
  const btn = document.getElementById('banco-nuevo');
  const dlg = document.getElementById('dlgBancoForm');
  const ifr = document.getElementById('frmBancoForm');
  const btnClose = document.getElementById('btnBancoFormClose');
  if (!btn || !dlg || !ifr) return;

  const buildUrl = () => {
    const base = window.FORM_BANCO_URL || (window.WEBAPP_BASE ? (window.WEBAPP_BASE + '?page=banco-form') : null);
    if (!base) return null;
    const u = new URL(base, location.href);
    u.searchParams.set('ts', Date.now().toString()); // cache-buster
    return u.toString();
  };

  function closeBancoForm(){
    if (dlg?.open) dlg.close();
    if (ifr) ifr.src = 'about:blank';
    // refresca Banco con el mes/año actuales
    try{
      const m = Number(document.getElementById('banco-month')?.value);
      const y = Number(document.getElementById('banco-year')?.value);
      if (!isNaN(m) && !isNaN(y) && typeof banco_loadStyled === 'function') {
        banco_loadStyled({ year:y, month:m }, banco_renderStyled);
      }
    }catch(e){}
  }
  window.closeBancoForm = closeBancoForm;
  
  // 💎 PROTEGIDO: Volvemos el listener asíncrono para evaluar el token primero
  btn.addEventListener('click', async () => {
    // 3. Apertura inmediata del formulario
    const url = buildUrl();
    if (!url) return;
    ifr.src = 'about:blank';
    dlg.showModal();
    requestAnimationFrame(() => { ifr.src = url; });
  });
  
  btnClose?.addEventListener('click', closeBancoForm);
}

/* =========================
  DEUDAS
  ========================= */
function deudas_loadData(params, cb){
  const tbl = document.getElementById('tabla-deudas');
  if (tbl) tbl.innerHTML = `
  <tbody>
    <tr>
      <td colspan="10" class="loading-cell">
        <i class="fa-solid fa-hourglass-half fa-spin" aria-hidden="true"></i>
        <span class="tit-value">Creando listado…</span>
      </td>
    </tr>
  </tbody>`;
  netRun()
    .withSuccessHandler(cb)
    .withFailureHandler(err => toast('Seccion Deudas error: ' + (err?.message || err)))
    .api_deudas_refreshAndGet(params || {});
}

function deu_formatNumber(n){
  const num = (typeof n === 'number') ? n : Number(n);
  return isNaN(num) ? (n==null?'':String(n)) : num.toLocaleString('es-PE', { minimumFractionDigits:2, maximumFractionDigits:2 });
}

function deu_formatDate(x) {
  if (!x) return '';
  const s = String(x).trim();
  // Si ya es un string tipo "03/08/2026" o "03-08-2026"
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mm = m[2].padStart(2, '0');
    const yy = m[3].slice(-2); // Extrae los últimos 2 dígitos del año
    return `${dd}-${mm}-${yy}`;
  }
  // Si es un objeto Date o Timestamp
  const d = new Date(x);
  if (isNaN(d.getTime())) return s;
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yy = String(d.getUTCFullYear()).slice(-2);
  return `${dd}-${mm}-${yy}`;
}

function deudas_render(payload) {
  try {
    const tbl = document.getElementById('tabla-deudas');
    if (!tbl) return;

    const { headers = [], rows = [], meta = {} } = payload || {};

    const colgroup = `
      <colgroup>
        <col style="width:9%">
        <col style="width:20%">
        <col style="width:11%">
        <col style="width:11%">
        <col style="width:12%">
        <col style="width:12%">
        <col style="width:12%">
        <col style="width:12%">
        <col style="width:12%">
        <col style="width:7%">
      </colgroup>`;

    // THEAD
    let thead = '<thead>';
    thead += `<tr><th colspan="10">${escapeHTML(meta.title || 'DEUDAS')}</th></tr>`;
    thead += '<tr>' + headers
      .map(h => `<th>${escapeHTML(h)}</th>`)
      .join('') + '</tr>';
    thead += '</thead>';

    // TBODY
    let tbody = '<tbody>';
    const n = rows.length;

    for (let i = 0; i < Math.max(0, n - 1); i++) {
      const r = rows[i];
      tbody += '<tr>';

      for (let j = 0; j < r.length; j++) {
        let val = r[j], html;
        let classes = [];

        // Alineaciones y Formatos
        if ([2, 3, 5, 6, 7, 8].includes(j)) {
          html = deu_formatNumber(val);
          classes.push('numeric');
        } else if (j === 4) {
          html = deu_formatDate(val);
        } else {
          html = (val == null ? '' : escapeHTML(val));
        }

        // Clases Estructurales y Colores por Columna
        if ([0, 5, 8].includes(j)) classes.push('bold');
        if (j === 1) { classes.push('text-left', 'col-titular'); }
        if (j === 3) { classes.push('col-4', 'col-blue-dark'); }
        if (j === 4) { classes.push('col-5', 'col-blue-dark'); }
        if (j === 5) { classes.push('col-6', 'col-red-light'); }
        if (j === 8) { classes.push('col-9', 'col-orange-dark'); }

        // Ocultar ceros exactos
        if (String(html).trim() === '0.00') html = '';

        const classAttr = classes.length ? ` class="${classes.join(' ')}"` : '';
        tbody += `<td${classAttr}>${html}</td>`;
      }
      tbody += '</tr>';
    }

    // Fila TOTALES
    if (n > 0) {
      const last = rows[n - 1] || [];
      tbody += '<tr class="row-totales">';
      tbody += `<td colspan="5" class="label-totales">TOTALES:</td>`;

      for (let j = 5; j < 10; j++) {
        const v = last[j];
        let html;

        if (j === 9) {
          const num = Number(v);
          html = isNaN(num) ? '' : num.toLocaleString('es-PE', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
        } else {
          html = deu_formatNumber(v);
          if (String(html).trim() === '0.00') html = '';
        }

        tbody += `<td class="numeric val-totales">${html}</td>`;
      }
      tbody += '</tr>';
    }

    tbody += '</tbody>';

    // Inyección en DOM
    tbl.innerHTML = colgroup + thead + tbody;

    // Actualización de KPIs
    const elCount = document.getElementById('deu-kpi-count');
    const elFecha = document.getElementById('deu-kpi-fecha');

    if (elCount) {
      const num = Number(meta.count);
      elCount.textContent = Number.isFinite(num) ? num.toLocaleString('es-PE') : (meta.count ?? '—');
    }
    if (elFecha) {
      elFecha.textContent = meta.fecha ? String(meta.fecha) : '—';
    }

  } catch (err) {
    console.error('[DEUDAS] render error:', err && err.stack || err);
    alert('Error render Deudas: ' + (err?.message || err));

    const tbl = document.getElementById('tabla-deudas');
    if (tbl) {
      const msg = escapeHTML(err?.message || String(err));
      // Estructura HTML válida dentro de una tabla
      tbl.innerHTML = `<tbody><tr><td colspan="10" class="error-cell">Error al renderizar Deudas: ${msg}</td></tr></tbody>`;
    }
  }
}

function setupDeudas() {
  const $min = document.getElementById('deu-min');
  const $btnR = document.getElementById('deu-refresh');

  const recargar = () => {
    const min = Number($min && $min.value);
    if (typeof deudas_loadData === 'function') {
      deudas_loadData({ minDebt: isNaN(min) ? 0 : min }, deudas_render);
    }
  };

  if ($btnR) {
    // Remover listener previo para evitar duplicaciones si se re-inicializa
    $btnR.removeEventListener('click', recargar);
    $btnR.addEventListener('click', recargar);
  }

  recargar();
}

/* ====================================
   LECTURAS / CONTÓMETROS 
   Render 1:1
   ==================================== */

function cont_buildColGroup(widths) {
  if (!Array.isArray(widths) || !widths.length) return '';
  const cols = widths.map(w => {
    const px = Number(w);
    const final = Number.isFinite(px) ? px : 81;
    return `<col style="width:${final}px">`;
  });
  return '<colgroup>' + cols.join('') + '</colgroup>';
}

function cont_applyMergesToMatrix(mat, merges) {
  if (!Array.isArray(mat) || !Array.isArray(merges)) return;
  const H = mat.length;
  if (!H) return;
  merges.forEach(m => {
    const rEnd = m.row + m.rowSpan;
    const cEnd = m.col + m.colSpan;
    for (let r = m.row; r < rEnd; r++) {
      for (let c = m.col; c < cEnd; c++) {
        if (r === m.row && c === m.col) continue;
        if (mat[r] && mat[r][c] != null) mat[r][c] = null;
      }
    }
  });
}

function cont_findTopLeftMerge(merges, r, c) {
  return (merges || []).find(m => m.row === r && m.col === c) || null;
}

function cont_alignClass(a) {
  const ha = String(a || 'left').toLowerCase();
  return ha === 'right' ? 'align-right' : (ha === 'center' ? 'align-center' : 'align-left');
}

const WRAP_COLS = new Set([1, 12, 13, 14, 15, 16]);
const CENTER_BODY_COLS = new Set([0, 10, 11, 12, 13, 14, 15, 16]);
const FONDOS_ULTIMOS = ['#b2d997', '#e79191', '#3c78d8', '#27ae60'];
function contometros_renderStyled(payload) {
  try {
    const tbl = document.getElementById('tabla');
    if (!tbl) return;

    const colWidths = payload?.colWidths || [];
    const header = payload?.header || {};
    const data = payload?.data || {};

    // ===== THEAD =====
    const Hvals = (header.values || []).map(r => r.slice());
    const Hmerg = header.merges || [];
    cont_applyMergesToMatrix(Hvals, Hmerg);
    const H = Hvals.length;
    const W = H ? (Hvals[0]?.length || 0) : ((data.values?.[0]?.length) || 0);

    let headHtml = '<thead class="sheet-head">';
    for (let r = 0; r < H; r++) {
      const rh = header.rowHeights?.[r];
      const trStyle = Number.isFinite(rh) ? ` style="height:${rh}px"` : '';
      headHtml += `<tr class="row${r + 1}"${trStyle}>`;

      for (let c = 0; c < W; c++) {
        const val = Hvals[r][c];
        if (val === null) continue;

        const merge = cont_findTopLeftMerge(Hmerg, r, c);
        const span = merge ? ` rowspan="${merge.rowSpan}" colspan="${merge.colSpan}"` : '';

        let bg = '#1a2230';
        let col = '#ffffff';
        let fw = 'bold';

        const textStr = String(val ?? '').trim();

        // Colores de Encabezado
        if (r === 1 && c === 0) { bg = '#F1C40F'; col = '#000000'; }
        else if (c === 3 && (r === 0 || r === 2)) { bg = '#3367D6'; col = '#ffffff'; }
        else if (r === 0 && c === 5) { bg = '#000000'; col = '#ffffff'; }
        else if (r === 0 && c === 8) { bg = '#E67E22'; col = '#ffffff'; }
        else if (textStr === 'Fecha') { bg = '#b5b8a4'; col = '#000000'; }
        else if (r === 2 && c === 8) { bg = '#E67E22'; col = '#ffffff'; }
        else if (r === 2 && c === 0) { bg = '#27ae60'; col = '#ffffff'; }
        else if (r === 2 && c === 10) { bg = '#ffffff'; col = '#2563eb'; }

        if (c >= 12 && c <= 15) {
          bg = FONDOS_ULTIMOS[c - 12];
          col = (c === 14) ? '#ffffff' : '#000000';
        }

        const needsWrap = WRAP_COLS.has(c);
        const cls = 'align-center' + (needsWrap ? ' wrap' : '');
        let styles = `background:${bg};color:${col};font-weight:${fw};`;

        if (needsWrap) {
          const w = colWidths?.[c];
          if (Number.isFinite(w)) styles += `max-width:${w}px;`;
        }

        const textOut = textStr
          .replace(/[\u00A0\u202F]/g, ' ')
          .replace(/\r?\n/g, ' ')
          .replace(/\s{2,}/g, ' ');

        headHtml += `<th class="${cls}" style="${styles}"${span}><div style="text-align:center;">${escapeHTML(textOut)}</div></th>`;
      }
      headHtml += '</tr>';
    }
    headHtml += '</thead>';

    // ===== TBODY =====
    const Bvals0 = (data.values || data.rows || []).map(r => r.slice());
    const Bmerg = data.merges || [];
    const Bvals = Bvals0.map(row => {
      const arr = Array.isArray(row) ? row.slice() : [];
      if (W && arr.length < W) arr.length = W;
      return arr;
    });
    cont_applyMergesToMatrix(Bvals, Bmerg);

    let bodyHtml = '<tbody>';
    for (let r = 0; r < Bvals.length; r++) {
      const baseRh = data.rowHeights?.[r];
      const rhBody = Number.isFinite(baseRh) ? Math.max(16, Math.round(baseRh * 0.40)) : null;
      bodyHtml += '<tr style="height: 60px;">';

      for (let c = 0; c < W; c++) {
        const val = Bvals[r][c];
        if (val === null) continue;
        const merge = cont_findTopLeftMerge(Bmerg, r, c);
        const span = merge ? ` rowspan="${merge.rowSpan}" colspan="${merge.colSpan}"` : '';

        let bg = (r % 2 === 0) ? '#111827' : '#1f2937';
        let col = '#e2e8f0';
        let fw = 'normal';

        if (c === 10) { bg = '#9e9c75'; col = '#000000'; fw = 'bold'; }
        else if (c === 11) { bg = '#000000'; col = '#000000'; }
        else if (c === 0) { bg = '#141d26'; col = '#ffffff'; fw = 'bold'; }
        else if (c === 3) { col = '#3498db'; fw = 'bold'; }
        else if (c === 8) { col = '#E67E22'; fw = 'bold'; }

        // Columnas M, N, O, P
        if (c === 12) {
          col = '#2ecc71';
        } else if (c === 13) {
          const valAlerta = String(val ?? '').trim();
          col = (valAlerta !== '-' && valAlerta !== '' && valAlerta !== '—') ? '#e74c3c' : '#95a5a6';
          fw = 'bold';
        } else if (c === 14) {
          col = '#ffffff';
        } else if (c === 15) {
          col = '#f39c12';
          fw = 'bold';
        }

        let ha = data.hAligns?.[r]?.[c] || 'left';
        if (c === 1) ha = 'left';
        else if (CENTER_BODY_COLS.has(c)) ha = 'center';

        const needsWrap = WRAP_COLS.has(c);
        const cls = (needsWrap ? 'wrap ' : '') + cont_alignClass(ha);
        let styles = `background:${bg};color:${col};font-weight:${fw};height:60px;line-height:14px;`;

        if (!needsWrap && Number.isFinite(rhBody)) {
          styles += `line-height:${Math.max(10, rhBody - 6)}px;`;
        }
        if (needsWrap) {
          const w = colWidths?.[c];
          if (Number.isFinite(w)) styles += `max-width:${w}px;`;
        }

        bodyHtml += `<td class="${cls}" style="${styles}"${span}><div style="text-align:${ha};">${val == null ? '' : escapeHTML(String(val))}</div></td>`;
      }
      bodyHtml += '</tr>';
    }
    bodyHtml += '</tbody>';

    // ===== CONTROL DE ANCHOS Y INYECCIÓN EN DOM =====
    const adjColWidths = Array.isArray(colWidths) ? colWidths.slice() : [];
    while (adjColWidths.length < W) adjColWidths.push(85);

    tbl.classList.add('sheet-table');
    tbl.innerHTML = cont_buildColGroup(adjColWidths) + headHtml + bodyHtml;

  } catch (err) {
    console.error('[LECTURAS] render error:', err);
  }
}

/** Llama al servidor (GAS) para traer formato+datos de Contómetros */
function contometros_loadStyled(params = {}, cb) {
  const tbl = document.getElementById('tabla');
  
  // Solo inserta el spinner dentro si la tabla está totalmente vacía o es la primera carga
  if (tbl && (!tbl.rows || tbl.rows.length === 0 || tbl.querySelector('.loading-cell'))) {
    tbl.classList.add('sheet-table');
    tbl.innerHTML = `
      <tbody>
        <tr>
          <td colspan="100" class="loading-cell">
            <i class="fa-solid fa-hourglass-half fa-spin" aria-hidden="true"></i>
            <span class="tit-value">Cargando Lecturas…</span>
          </td>
        </tr>
      </tbody>`;
  }

  netRun()
    .withSuccessHandler(payload => {
      if (!payload || payload.error) {
        if (tbl) {
          tbl.innerHTML = `<tbody><tr><td class="error-cell">Payload vacío (¿deployment viejo?).</td></tr></tbody>`;
        }
        return;
      }
      
      // Ejecuta la función de pintado que optimizamos anteriormente
      if (typeof cb === 'function') cb(payload);
    })
    .withFailureHandler(err => {
      console.error('[LECTURAS] GAS error:', err);
      if (window.toast) toast('Lecturas Server Error: ' + (err?.message || err));
      if (tbl) {
        tbl.innerHTML = `<tbody><tr><td class="error-cell">Error: ${escapeHTML(err?.message || String(err))}</td></tr></tbody>`;
      }
    })
    .api_contometros_getStyled(params); // 👈 Pasa 'params' al servidor en lugar de {}
}

function closeContometrosForm() {
  const dlg = document.getElementById('dlgContometros');
  const ifr = document.getElementById('frmContometros');
  if (dlg && dlg.open) dlg.close();
  if (ifr) ifr.src = 'about:blank';
  contometros_loadStyled({}, contometros_renderStyled);
}

/* =========================
   CONSULTAS - Lógica General
   ========================= */

function hidratarSetsGlobales(depas, servs) {
  const norm = window.norm || (s => String(s || '').trim().toUpperCase());
  if (Array.isArray(depas) && depas.length) {
    window.DEPA_SET = new Set(depas.map(norm));
  }
  if (Array.isArray(servs) && servs.length) {
    window.SERV_SET = new Set(servs.map(norm));
  }
}

function popularCombo(depaIds) {
  const sel = document.getElementById('consulta-depa');
  if (!sel) return;

  const norm = window.norm || (s => String(s || '').trim().toUpperCase());
  const items = Array.isArray(depaIds) ? depaIds.slice() : [];
  const seen = new Set();
  const uniques = [];

  for (const v of items) {
    const k = norm(v);
    if (k && !seen.has(k)) { 
      seen.add(k); 
      uniques.push(v); 
    }
  }

  uniques.sort((a, b) => String(a).localeCompare(String(b), 'es', { numeric: true, sensitivity: 'base' }));
  sel.innerHTML =
    `<option value="">Select Depa...</option>` +
    uniques.map(v => `<option value="${escapeHTML(v)}">${escapeHTML(v)}</option>`).join('');
}

function setupConsultasSelect() {
  const sel = document.getElementById('consulta-depa');
  if (!sel) return;

  // CASO A: Si ya cargó en memoria RAM al inicio, lo puebla en 0 ms
  if (typeof window.LISTAS !== 'undefined' && window.LISTAS?.depaIds?.length) {
    hidratarSetsGlobales(window.LISTAS.depaIds, window.LISTAS.servIds);
    popularCombo(window.LISTAS.depaIds);
    return;
  }

  // CASO B: Red de seguridad por si hubo microcorte al arrancar
  netRun()
    .withSuccessHandler((res) => {
      const depas = res?.depaIds || (Array.isArray(res) ? res : []);
      const servs = res?.servIds || [];

      if (depas.length > 0) {
        document.title = tituloApp(depas.length);
      }

      window.LISTAS = window.LISTAS || {};
      window.LISTAS.depaIds = depas;
      window.LISTAS.servIds = servs;

      hidratarSetsGlobales(depas, servs);
      popularCombo(depas);
    })
    .withFailureHandler((err) => {
      console.error('Error al cargar lista de departamentos en Consultas:', err);
    })
    .getListasIdBanco();
}

// HELPERS DE TABLA Y PARSEO
function cons_buildThead() {
  return `
    <thead>
      <tr>
        <th class="rec-header align-center" colspan="2">📑 RECIBOS EMITIDOS</th>
        <th class="mov-header align-center" colspan="3">🏦 MOVIMIENTOS BANCARIOS</th>
      </tr>
      <tr>
        <th class="rec-header">Fecha-Recibo</th>
        <th class="rec-header">Monto-Recibo</th>
        <th class="mov-header">Fecha-Pago</th>
        <th class="mov-header">Descripción</th>
        <th class="mov-header">Abono</th>
      </tr>
    </thead>`;
}

function cons_formatoPEN(n) {
  return Number(n || 0).toLocaleString('es-PE', { style: 'currency', currency: 'PEN', minimumFractionDigits: 2 });
}

function cons_parseMontoCell(txt) {
  const raw = (txt ?? '').toString().replace(/\u00A0/g, '').trim();
  if (!raw) return 0;
  const neg = raw.includes('-');
  let s = raw.replace(/-/g, '').replace(/[^\d.,]/g, '');
  const lastComma = s.lastIndexOf(',');
  const lastDot   = s.lastIndexOf('.');
  const lastSep   = Math.max(lastComma, lastDot);

  if (lastSep >= 0) {
    const intPart = s.slice(0, lastSep).replace(/[^\d]/g, '');
    const decPart = s.slice(lastSep + 1).replace(/[^\d]/g, '');
    s = intPart + (decPart ? '.' + decPart : '');
  } else {
    s = s.replace(/[^\d]/g, '');
  }
  let n = s ? parseFloat(s) : 0;
  if (isNaN(n)) n = 0;
  return neg ? -n : n;
}

function cons_obtenerClaveMesAnio(valor) {
  if (Object.prototype.toString.call(valor) === '[object Date]' && !isNaN(valor)) {
    return valor.getFullYear() + "-" + (valor.getMonth() + 1);
  }
  const t = (valor ?? '').toString().trim();
  const m = t.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (m) {
    let mes  = parseInt(m[2], 10);
    let anio = m[3];
    if (anio.length === 2) anio = "20" + anio;
    return anio + "-" + mes;
  }
  return null;
}

function cons_render(data) {
  if (data) window.lastDataConsultas = data;
  const tbl = document.getElementById('tabla-cons');
  if (!tbl) return;

  tbl.removeAttribute('aria-busy');

  const meta = document.getElementById('cons-meta');
  if (meta) {
    const depa = data?.activeValue ?? '—';
    const tit  = data?.titular ?? '—';
    meta.innerHTML = `<span class="label">Dpto:</span> <span class="value">${escapeHTML(depa)}</span> ·
      <span class="label">🧑:</span> <span class="value tit-value">${escapeHTML(tit)}</span>`;
  }

  const colgroup = `
    <colgroup>
      <col><col><col><col><col>
    </colgroup>`;

  // Si no hay datos para el departamento
  if (!data || (!data.movim?.length && !data.recibos?.length)) {
    if (meta) {
      const depa = data?.activeValue ?? '—';
      const tit  = data?.titular ?? '—';
      meta.innerHTML = `<span class="label">Dpto:</span> <span class="value">${escapeHTML(depa)}</span> ·
        <span class="label">Titular:</span> <span class="value tit-value">${escapeHTML(tit)}</span>`;
    }
    tbl.innerHTML = colgroup + cons_buildThead() +
      `<tbody><tr><td colspan="5" style="padding:10px; text-align:center;">Sin datos para el departamento seleccionado.</td></tr></tbody>`;
    
    document.getElementById('cons-totB').textContent = cons_formatoPEN(0);
    document.getElementById('cons-totE').textContent = cons_formatoPEN(0);
    const difEl = document.getElementById('cons-difBE');
    if (difEl) {
      difEl.textContent = cons_formatoPEN(0);
      difEl.classList.remove('m-pos', 'm-neg');
    }
    return;
  }

  const movim   = data.movim   || []; 
  const recibos = data.recibos || []; 
  const totalFilas = Math.max(movim.length, recibos.length);

  // Conteo por mes-año (para ícono de pagos múltiples)
  const mesAnioCounts = {};
  movim.forEach(m => {
    const valor = m && m[0];
    const key = cons_obtenerClaveMesAnio(valor);
    if (key) mesAnioCounts[key] = (mesAnioCounts[key] || 0) + 1;
  });

  // =========================================================================
  // PARSER SEGURO CON MARGEN DE TOLERANCIA DECIMAL (EPSILON = 0.01)
  // =========================================================================
  const parseSeguro = (valStr) => {
    if (valStr === null || valStr === undefined) return 0;
    const limpio = String(valStr).replace(/[^0-9.-]/g, '');
    const num = parseFloat(limpio);
    return isNaN(num) ? 0 : num;
  };

  // 🔴 LECTURA DIRECTA: Prioriza el valor enviado por el Backend en data.saldoDeudaRecibos
  let saldoDeudaRestante = data?.saldoDeudaRecibos !== undefined
    ? Math.round(Number(data.saldoDeudaRecibos) * 100) / 100
    : parseSeguro(document.getElementById('s-rec')?.textContent);

  const marcasRecibos = recibos.map(r => {
  const montoRecibo = parseSeguro(r[1]);
    
    if (montoRecibo <= 0 || saldoDeudaRestante <= 0) {
      return ''; // Sin marca (Pagado al 100%)
    }

    const dif = saldoDeudaRestante - montoRecibo;

    if (dif >= -0.01) {
      // Deuda cubre el 100% del recibo -> Pendiente Total
      saldoDeudaRestante = Math.max(0, dif);
      return ' <span title="Pendiente de Pago (100%)" style="cursor:help;">🔴</span>';
    } else {
    // Deuda cubre solo una parte -> La deuda restante es lo que falta de este recibo
    const faltaPagar = saldoDeudaRestante;
    saldoDeudaRestante = 0;

    const porcentajePagado = Math.round(((montoRecibo - faltaPagar) / montoRecibo) * 100);
    // Evaluamos si lo adeudado supera el 50% del valor del recibo
    const esDeudaMayor50 = faltaPagar > (montoRecibo * 0.50);
      

    if (esDeudaMayor50) {
      // Deuda > 50%: Suma al R.A. (Amarillo)
      return ` <span title="Pago Parcial del ${porcentajePagado}% (Falta: ${cons_formatoPEN(faltaPagar)})" style="cursor:help;">🟡</span>`;
    } else {
      // Deuda <= 50%: Abono fuerte / Saldo insignificante (Verde)
      return ` <span title="Pago Parcial del ${porcentajePagado}% (Falta: ${cons_formatoPEN(faltaPagar)})" style="cursor:help;">🟢</span>`;
    }
  }
  });
  // =========================================================================
  // =========================================================================

  let tbody = '';
  for (let i = 0; i < totalFilas; i++) {
    const rec = recibos[i] || ["", ""];
    const mov = movim[i]   || ["", "", ""];

    const aHTML = rec[0] != null ? escapeHTML(rec[0]) : '';
    let bHTML = rec[1] != null ? escapeHTML(rec[1]) : '';

    // Inyección visual de la marca
    if (bHTML && marcasRecibos[i]) {
      bHTML += marcasRecibos[i];
    }

    let cHTML = mov[0] != null ? escapeHTML(mov[0]) : '';
    const key = cons_obtenerClaveMesAnio(mov[0]);
    if (cHTML && key && mesAnioCounts[key] > 1) {
      cHTML += ' <span title="Mes con múltiples pagos" style="cursor:help;">ℹ️</span>';
    }
    const dHTML = mov[1] != null ? escapeHTML(mov[1]) : '';
    const eHTML = mov[2] != null ? escapeHTML(mov[2]) : '';

    tbody += `<tr>
      <td>${aHTML}</td>
      <td class="col-rec-monto">${bHTML}</td>
      <td>${cHTML}</td>
      <td>${dHTML}</td>
      <td class="col-mov-abono">${eHTML}</td>
    </tr>`;
  }

  tbl.innerHTML = colgroup + cons_buildThead() + `<tbody>${tbody}</tbody>`;

  // Cálculo de totales desde el DOM (sin alterar lógica ni resultados)
  const tb = tbl.tBodies[0];
  let sumB = 0, sumE = 0;
  for (const tr of tb.rows) {
    if (!tr.cells || tr.cells.length < 5) continue;
    sumB += cons_parseMontoCell(tr.cells[1].textContent);
    sumE += cons_parseMontoCell(tr.cells[4].textContent);
  }
  const diff = sumB - sumE;

  const put = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = cons_formatoPEN(val);
  };
  put('cons-totB', sumB);
  put('cons-totE', sumE);

  const difEl = document.getElementById('cons-difBE');
  if (difEl) {
    difEl.textContent = cons_formatoPEN(diff);
    difEl.classList.remove('m-pos', 'm-neg');
    if (diff < 0) difEl.classList.add('m-neg');
    else if (diff > 0) difEl.classList.add('m-pos');
  }
}

function cons_resetTotales(placeholder = '—') {
  const put = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  put('cons-totB', placeholder);
  put('cons-totE', placeholder);
  const difEl = document.getElementById('cons-difBE');
  if (difEl) {
    difEl.textContent = placeholder;
    difEl.classList.remove('m-pos', 'm-neg');
  }
}

function cons_renderSaldos(data) {
  if (!data) return;

  const cleanNum = (val) => {
    if (typeof val === 'number') return val;
    const n = parseFloat(String(val || 0).replace(/[^\d.-]/g, ''));
    return isNaN(n) ? 0 : n;
  };

  try {
    document.getElementById("s-depa").textContent = data.depa || '';
    document.getElementById("s-rec").textContent  = cons_formatoPEN(cleanNum(data.rec));
    document.getElementById("s-mor").textContent  = cons_formatoPEN(cleanNum(data.mor));
    document.getElementById("s-mul").textContent  = cons_formatoPEN(cleanNum(data.mul));
    document.getElementById("s-acum").textContent = data.acum  || '0';
    document.getElementById("s-act").textContent  = cons_formatoPEN(cleanNum(data.act));
  } catch (e) {
    console.error("Error renderizando saldos:", e);
  }
  document.getElementById("s-loader")?.classList.add("hidden");
}

/* ==========================================================
VISUALIZACIÓN DE RECIBOS PDF
========================================================== */
async function cons_consultar() {
  const sel = document.getElementById('consulta-depa');
  const val = (sel && sel.value || '').trim();
  const tbl = document.getElementById('tabla-cons');
  const btn = document.getElementById('cons-buscar');

  if (!val) {
    if (typeof window.toast === 'function') toast("⚠️ Selecciona el Departamento a Consultar (❓)");
    return;
  }

  // 1. Loader e interfaz inicial
  const panelSaldos = document.getElementById('panel-saldos-container');
  const loaderSaldos = document.getElementById('s-loader');
  if (panelSaldos) panelSaldos.style.display = 'block';
  if (loaderSaldos) loaderSaldos.classList.remove('hidden');

  ['s-depa', 's-rec', 's-acum', 's-mor', 's-mul', 's-act'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = '...';
  });

  const prevTxt = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Espere…'; }

  const meta = document.getElementById('cons-meta');
  if (meta) {
    meta.innerHTML = `<span class="label">Dpto:</span> <span class="value">${escapeHTML(val)}</span> · <span class="label">Titular:</span> <em> -- </em>`;
  }

  if (tbl) {
    tbl.setAttribute('aria-busy', 'true');
    tbl.innerHTML = `
      <tbody>
        <tr>
          <td colspan="5" class="loading-cell" style="padding:15px;text-align:center;">
            <i class="fa-solid fa-hourglass-half fa-spin" aria-hidden="true"></i>
            <span class="tit-value"> Cargando Historial…</span>
          </td>
        </tr>
      </tbody>`;
  }

  if (typeof cons_resetTotales === 'function') cons_resetTotales();
  const resetBtn = () => { if (btn) { btn.disabled = false; btn.textContent = prevTxt || '🔎 Consultar'; } };
  const userActivo = window.usuarioActivo();

  // 3. Petición 1: Historial de Recibos y Movimientos
  netRun()
  .withSuccessHandler((data) => {
    tbl?.removeAttribute('aria-busy');
    resetBtn();

    // 🎯 VALIDACIÓN: Verificar si la respuesta trae movimientos o recibos
    const tieneMovim = data && data.movim && data.movim.length > 0;
    const tieneRecibos = data && data.recibos && data.recibos.length > 0;

    if (!data || (!tieneMovim && !tieneRecibos)) {
      // 📌 Caso: La base de datos está vacía o el dpto no tiene registros
      if (meta) {
        meta.innerHTML = `<span class="label">Dpto:</span> <span class="value">${escapeHTML(val)}</span> · <span class="label">Titular:</span> <em>${escapeHTML(data?.titular || 'SIN REGISTRO')}</em>`;
      }
      
      if (tbl) {
        tbl.innerHTML = `<tbody>
          <tr>
            <td colspan="5" style="padding:20px; text-align:center; color:#94a3b8; font-weight:500;">
              <i class="fa-solid fa-folder-open" style="font-size:1.5rem; margin-bottom:8px; display:block;"></i>
              No hay datos ni movimientos registrados para mostrar.
            </td>
          </tr>
        </tbody>`;
      }
      return;
    }

    // 📌 Caso normal: Hay datos registrados
    if (typeof cons_render === 'function') cons_render(data);
    })
    .withFailureHandler((err) => {
      console.error("Error crítico de red/servidor:", err);
      if (meta) meta.textContent = 'Error de conexión con el servidor.';
      if (typeof cons_resetTotales === 'function') cons_resetTotales();
      
      if (tbl) {
        tbl.innerHTML = `<tbody>
          <tr>
            <td colspan="5" style="padding:12px; color:#fca5a5; text-align:center;">
              🚨 Error de Conexón con el servidor.
            </td>
          </tr>
        </tbody>`;
        tbl.removeAttribute('aria-busy');
      }
      resetBtn();
    })
    .getRecibosMovimientos(val, getAuthToken());

  // 4. Petición 2: Saldos del Departamento
  netRun()
    .withSuccessHandler((saldosData) => {
      cons_renderSaldos(saldosData);
    })
    .withFailureHandler((err) => {
      console.error("Error api_Saldos_Para_Modal:", err);
      document.getElementById("s-loader")?.classList.add("hidden");
    })
    .api_Saldos_Para_Modal(val, getAuthToken());
}

async function cons_abrirReciboPDF() {
  const btn = document.getElementById('btn-ver-recibo');
  if (!btn) return;

  // 1. Si el botón ya tiene el enlace generado y el usuario hace clic para abrirlo
  if (btn.getAttribute('data-estado') === 'link') {
    setTimeout(() => {
      btn.innerHTML = '📂 Buscar';
      btn.classList.remove('btn-pdf-success');
      btn.removeAttribute('data-estado');
      btn.disabled = false;
    }, 500);
    return;
  }

  // 2. Extraer los valores de búsqueda
  const selDepa = document.getElementById('consulta-depa');
  const selMes  = document.getElementById('recibo-mes');
  const selAnio = document.getElementById('recibo-anio');

  const dpto = (selDepa?.value || '').trim();
  const mes  = selMes?.value;
  const anio = selAnio?.value;

  if (!dpto) {
    if (window.toast) toast("⚠️ Selecciona el Departamento a Consultar (❓)"); 
    return; 
  }

  btn.disabled = true;
  btn.textContent = '⏳ Buscando...';

  // 3. Consulta al backend
  netRun()
    .withSuccessHandler((res) => {
      btn.disabled = false;
      if (res?.status === "OK" && res?.url) {
        btn.setAttribute('data-estado', 'link'); 
        btn.classList.add('btn-pdf-success');
        // Transforma el botón en un enlace directo al PDF en Drive
        btn.innerHTML = `<a href="${escapeHTML(res.url)}" target="_blank" style="color:#fff; text-decoration:none;">📥 Ver Recibo</a>`;
        if (window.toast) toast("Recibo Encontrado 📝");
      } else {
        btn.innerHTML = '📂 Buscar';
        alert(res?.msg || 'No se encontró el recibo para ese periodo.');
      }
    })
    .withFailureHandler((err) => {
      btn.disabled = false;
      btn.innerHTML = '📂 Buscar';
      alert('Error de conexión: ' + (err?.message || err));
    })
    .consultaRecibosPDF(dpto, mes, anio, window.usuarioActivo()); // 👈 Llama a consultaRecibosPDF
}

// funcion modificada al migrar desde el GAS
async function cons_ReciboActualPDF() {
  const btn = document.getElementById('btn-recibo-curso');
  if (!btn) return;

  const selDepa = document.getElementById('consulta-depa');
  const dpto = (selDepa?.value || '').trim();

  if (!dpto) {
    if (window.toast) toast("⚠️ Selecciona el Departamento a Consultar (❓)"); 
    return; 
  }

  btn.disabled = true;
  btn.textContent = '⏳ Generando...';

  netRun()
    .withSuccessHandler((res) => {
      btn.disabled = false;
      btn.textContent = '📝 Recibo en Curso';

      if (res?.status === "OK" && res?.html) {
        // Abrir ventana emergente inmediata con el recibo listo para guardar como PDF o imprimir
        const ventana = window.open('', '_blank');
        if (ventana) {
          ventana.document.open();
          ventana.document.write(res.html);
          ventana.document.close();
        } else {
          alert("Por favor permita las ventanas emergentes para visualizar el recibo.");
        }
        if (window.toast) toast("Recibo generado al instante ⚡");
      } else {
        alert(res?.error || 'No se pudo generar el recibo.');
      }
    })
    .withFailureHandler((err) => {
      btn.disabled = false;
      btn.textContent = '📝 Recibo en Curso';
      alert('Error: ' + (err?.message || err));
    })
    .generadorPDFreciboDepa(dpto, getAuthToken());
}


/* ====================================
Control&Op. // (A1:Q77)
api_Recibos_getData(params)
==================================== */
function recibos_renderBody(payload){
  const tbl = document.getElementById('tabla-recibos');
  if (!tbl) return;
  const rows = (payload && payload.rows) || [];
  // Construimos SOLO el TBODY; conservamos <colgroup> y <thead>
  let tbody = '<tbody>';
  for (let r = 0; r < rows.length; r++){
    const row = rows[r] || [];
    tbody += '<tr>';
    for (let c = 0; c < row.length; c++){
    const raw = row[c];
    const txt = (raw == null ? '' : String(raw));
    // Un único atributo style acumulando reglas
    let style = '';
    if (c === 0) { style += 'font-weight:700;';}
    if (c === 6 || c === 7) {style += 'color:#D54A23;';}
    if (c === 10){
      let s = txt.replace(/\s/g,'');
      if (s.includes(',') && s.includes('.')) s = s.replace(/\./g,'').replace(',', '.');
      else s = s.replace(',', '.');
      const n = parseFloat(s.replace(/[^\d.-]/g,''));
      style += `color:${(Number.isFinite(n) && n > 0) ? '#D54A23' : '#444444'};`;
    }
    // L (índice 11): <0 => #FE9D01, si no => #FFFFFF
    if (c === 11){
      let s2 = txt.replace(/\s/g,'');
      if (s2.includes(',') && s2.includes('.')) s2 = s2.replace(/\./g,'').replace(',', '.');
      else s2 = s2.replace(',', '.');
      const n2 = parseFloat(s2.replace(/[^\d.-]/g,''));
      style += `color:${(Number.isFinite(n2) && n2 < 0) ? '#FE9D01' : '#FFFFFF'};`;
    }
    if (c === 12) {style += 'color:#CDC03D;';}
    if (c === 13) {style += 'color:#01F570;';}
    if (c === 15) {style += 'background-color:#4B4932;'; }
    if (c === 16) {style += 'color:#808888;';}
    const TOOLTIP_COLS = new Set([1, 14]);
    const titleAttr = (TOOLTIP_COLS.has(c) && txt)? ` title="${escapeHTML(txt)}"`: '';
    tbody += `<td${style ? ` style="${style}"` : ''}${titleAttr}>${escapeHTML(txt)}</td>`;
    }
    tbody += '</tr>';
  }
  tbody += '</tbody>';
  const colgroup = tbl.querySelector('colgroup')?.outerHTML || '';
  const thead    = tbl.tHead ? tbl.tHead.outerHTML : '';
  tbl.innerHTML  = colgroup + thead + tbody;
}

function setupRecibos(callbackFinal) {
  const tbl = document.getElementById('tabla-recibos');
  if (!tbl) return;
  const now = new Date();
  const mes = now.toLocaleString('es-PE', { month: 'long' });
  const anio = now.getFullYear();
  const etiqueta = mes.charAt(0).toUpperCase() + mes.slice(1) + '-' + anio;
  const mesCell = document.getElementById('recibos-mes');
  if (mesCell) mesCell.textContent = etiqueta;
  netRun()
    .withSuccessHandler(payload => {
      recibos_renderBody(payload);
      if (typeof callbackFinal === 'function') callbackFinal(); // 👈 Restaura en 0 ms
    })
    .withFailureHandler(err => {
      toast?.('Error Sección Recibos: ' + (err?.message || err));
      if (typeof callbackFinal === 'function') callbackFinal();
    })
    .api_recibos_getData({ authToken: getAuthToken() });
}

uiPaintCell({tableId: 'tabla-recibos',section: 'thead', row: 1,col: 1,bg:'#228447',align: 'center', radius:8});
uiPaintCell({tableId: 'tabla-recibos',section: 'thead', row: 1,col: 3, bg:'#44552A',color: '#A3D7FF', align: 'center', radius:8});
uiPaintCell({ tableId:'tabla-recibos', section:'thead', row:2, col:7,   color:'#FF7782' }); // G
uiPaintCell({ tableId:'tabla-recibos', section:'thead', row:2, col:8,   color:'#FF7782' }); // H
uiPaintCell({ tableId:'tabla-recibos', section:'thead', row:2, col:11,  color:'#FF7782' }); // K
uiPaintCell({ tableId:'tabla-recibos', section:'thead', row:2, col:13,   color:'#FECB01' }); // M
uiPaintCell({ tableId:'tabla-recibos', section:'thead', row:2, col:14,   color:'#9CF5CD',bg:'#3F5E44' }); // N
uiPaintCell({ tableId:'tabla-recibos', section:'thead', row:2, col:15,   color:'#9CF5CD',bg:'#3F5E44' }); // O

// 1. Funciónes para abrir el modal Exoneraciones & Reintegros Multas & Configuraciones  Globales
// Variable local para almacenar las deudas en memoria al consultar el modal
let deudasDepaModal = { morNum: 0, mulNum: 0, recNum: 0, actNum: 0 };
let tieneExoneracionPrevia = false;
let morasDelPeriodo = 0;
let multasPreviasDepa = { multaInasist: 0, multaNormas: 0 };


function abrirModalExon() {
  const modal = document.getElementById('modal-exon-desc');
  if (!modal) return;

  modal.style.display = 'flex';
  limpiarControlesExon(); // 👈 Ahora sí encontrará la función
  

  const select = document.getElementById('exon-depa');
  if (select && select.options.length <= 1) {
    const depas = (window.LISTAS?.depaIds) ? window.LISTAS.depaIds : [];
    select.innerHTML = '<option value="">Seleccione Departamento...</option>';
    depas.forEach(id => {
      let opt = document.createElement('option');
      opt.value = id;
      opt.textContent = id;
      select.appendChild(opt);
    });
  }
}

function cerrarModalExon() {
  const modal = document.getElementById('modal-exon-desc');
  if (modal) modal.style.display = 'none';
  limpiarControlesExon();
}

function limpiarControlesExon() {
  const ids = [
    'exon-moras-totales-check', 'exon-multas-totales-check',
    'exon-actual-moras-check', 'exon-moras-check'
  ];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.checked = false; el.disabled = false; }
  });

  const depa = document.getElementById('exon-depa');
  const concepto = document.getElementById('exon-concepto');
  const monto = document.getElementById('exon-monto');
  const descrip = document.getElementById('exon-descrip');

  if (depa) depa.value = "";
  if (concepto) { 
    concepto.value = "Select"; 
    concepto.disabled = false; 
    concepto.style.backgroundColor = "#0f172a"; 
    concepto.style.color = "#ffffff"; 
  }
  if (monto) { 
    monto.value = ""; 
    monto.disabled = false; 
    monto.style.backgroundColor = "#0f172a"; 
    monto.style.color = "#ffffff"; 
  }
  if (descrip) { descrip.value = ""; descrip.disabled = false; }

  ['exon-s-rec', 'exon-s-mor', 'exon-s-mul', 'exon-s-act'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = 'S/ 0.00';
  });
  const acumEl = document.getElementById('exon-s-acum');
  if (acumEl) acumEl.textContent = '0';

  if (typeof deudasDepaModal !== 'undefined') {
    deudasDepaModal = { morNum: 0, mulNum: 0, recNum: 0, actNum: 0 };
  }
  if (typeof tieneExoneracionPrevia !== 'undefined') {
    tieneExoneracionPrevia = false;
  }
}

// CONTROLADORES DE LOS 5 CHECKBOXES (Reglas de Exclusión y Simultaniedad)
function sincronizarEstadoControlesExon() {
  const chkMorTot = document.getElementById('exon-moras-totales-check');
  const chkMulTot = document.getElementById('exon-multas-totales-check');
  const chkPer    = document.getElementById('exon-actual-moras-check');
  const chkCong   = document.getElementById('exon-moras-check');
  const chkElim   = document.getElementById('exon-eliminar-check');

  const cboConcepto = document.getElementById('exon-concepto');
  const inpMonto    = document.getElementById('exon-monto');

  // CASO 0: TODOS DESMARCADOS  (🕒 + 👮‍♂️ + 📆 + 🚩 ) MENOS 🚫
  if (!chkMorTot?.checked && !chkMulTot?.checked && !chkPer?.checked && !chkCong?.checked && !chkElim.checked) {
    if (cboConcepto) { cboConcepto.value = "Select"; cboConcepto.disabled = false; }
    if (inpMonto) { inpMonto.value = 0.00; inpMonto.disabled = false; }
    return;
  }

  // CASO 1: AMBOS MARCADOS (🕒 + 👮‍♂️)
  if (chkMorTot?.checked && chkMulTot?.checked) {
    if (cboConcepto) { cboConcepto.value = "MORAS&MULTAS"; cboConcepto.disabled = true; }
    if (inpMonto) { inpMonto.value = (deudasDepaModal.morNum + deudasDepaModal.mulNum).toFixed(2); inpMonto.disabled = true; }
    return;
  }

  // CASO 2: SOLO MORAS TOTALES (🕒)
  if (chkMorTot?.checked) {
    if (cboConcepto) { cboConcepto.value = "MORAS"; cboConcepto.disabled = true; }
    if (inpMonto) { inpMonto.value = deudasDepaModal.morNum.toFixed(2); inpMonto.disabled = true; }
    return;
  }

  // CASO 3: SOLO MULTAS TOTALES (👮‍♂️)
  if (chkMulTot?.checked) {
    if (cboConcepto) { cboConcepto.value = "MULTAS"; cboConcepto.disabled = true; }
    if (inpMonto) { inpMonto.value = deudasDepaModal.mulNum.toFixed(2); inpMonto.disabled = true; }
    return;
  }

  // CASO 4: MORAS PERIODO ACTUAL (📆)
  if (chkPer?.checked) {
    if (cboConcepto) { cboConcepto.value = "MORAS"; cboConcepto.disabled = true; }
    if (inpMonto) { inpMonto.value = morasDelPeriodo.toFixed(2); inpMonto.disabled = true; }
    return;
  }

  // CASO 5: CONGELAR DEFINITIVO (🚩) — también liquida la mora del periodo actual, si existe
  if (chkCong?.checked) {
    if (cboConcepto) { cboConcepto.value = "MORAS"; cboConcepto.disabled = true; }
    if (inpMonto) { inpMonto.value = Number(morasDelPeriodo).toFixed(2); inpMonto.disabled = true; }
    return;
  }

  // CASO 6: NINGUNO MARCADO (Ajuste Manual / Reintegro)
  if (cboConcepto) cboConcepto.disabled = false;
  if (inpMonto) inpMonto.disabled = false;

}

// Listener para detectar cambio de departamento buscar exoneracion de moras y descripcion existente
document.getElementById('exon-depa')?.addEventListener('change', function() {
  const idDepa = this.value;
  if (!idDepa) {
    limpiarControlesExon();
    return;
  }

  const btnSave = document.getElementById('btn-save-exon');
  const loader = document.getElementById('exon-s-loader');
  if (btnSave) { btnSave.disabled = true; btnSave.textContent = "⏳ Consultando..."; }
  if (loader) loader.classList.remove('hidden');

  // 1. Consultar saldos en tiempo real
  netRun()
    .withSuccessHandler(resSaldos => {
      if (loader) loader.classList.add('hidden');
      if (btnSave) { btnSave.disabled = false; btnSave.textContent = "💾 Registrar Evento"; }

      if (resSaldos) {
        document.getElementById('exon-s-rec').textContent = resSaldos.rec || 'S/ 0.00';
        document.getElementById('exon-s-mor').textContent = resSaldos.mor || 'S/ 0.00';
        document.getElementById('exon-s-mul').textContent = resSaldos.mul || 'S/ 0.00';
        document.getElementById('exon-s-act').textContent = resSaldos.act || 'S/ 0.00';
        document.getElementById('exon-s-acum').textContent = resSaldos.acum || '0';

        deudasDepaModal.morNum = Number(resSaldos.morNum) || 0;
        deudasDepaModal.mulNum = Number(resSaldos.mulNum) || 0;
        const chkMorTot = document.getElementById('exon-moras-totales-check');
        const chkMulTot = document.getElementById('exon-multas-totales-check');
        chkMorTot.disabled = true; chkMulTot.disabled = true;
        chkMorTot.checked = false; chkMulTot.checked = false;
        if (deudasDepaModal.morNum > 0){ chkMorTot.disabled = false; }
        if (deudasDepaModal.mulNum > 0){ chkMulTot.disabled = false; }
      }
    })
    .withFailureHandler(err => {
      if (loader) loader.classList.add('hidden');
      if (btnSave) { btnSave.disabled = false; btnSave.textContent = "💾 Registrar Evento"; }
      console.error("Error saldos:", err);
    })
    .api_Saldos_Para_Modal(idDepa, getAuthToken());

  // 2. Verificar si tiene exoneraciones vigentes
  netRun()
    .withSuccessHandler(res => {
      const chkElim = document.getElementById('exon-eliminar-check');
      const chkCongelar = document.getElementById('exon-moras-check');
      const chkPeriodo = document.getElementById('exon-actual-moras-check');
      const inputDescrip = document.getElementById('exon-descrip');
      const inpMonto    = document.getElementById('exon-monto');
      const cboConcepto = document.getElementById('exon-concepto');
      const tieneActiva = Boolean(res?.tieneFormula || res?.tieneExoneracion);
      const morasdePeriod = Number(res?.morasPeriodo);
      tieneExoneracionPrevia = tieneActiva;
      morasDelPeriodo = morasdePeriod;

      if (tieneActiva) {
        if (chkElim) { chkElim.checked = true; chkElim.disabled = true;}
        if (chkCongelar) { chkCongelar.disabled = true; chkCongelar.checked = false; }
        if (chkPeriodo) { chkPeriodo.disabled = true; chkPeriodo.checked = false; }
        if (inputDescrip) inputDescrip.value = res.descripExistente || "";
        if (inpMonto){inpMonto.disabled = true; inpMonto.value = res.montoExistente || 0;} 
        if (cboConcepto){cboConcepto.disabled = true; cboConcepto.value = res.conceptoExistente || ""; cboConcepto.disabled = true;}
        alert(`ℹ️ El Dpto. ${idDepa} cuenta con una Exoneración Activa.`);
        //if (window.toast) toast(`ℹ️ El Dpto. ${idDepa} cuenta con una Exoneración Activa.`);
      } else {
        if (chkElim) { chkElim.checked = false; chkElim.disabled = true;}
        if (chkCongelar) { chkCongelar.disabled = false; }
        // 📆 solo se habilita si el depa tiene mora acumulada en el periodo actual
        if (chkPeriodo) { chkPeriodo.disabled = !(morasdePeriod > 0); }
        if (inputDescrip) {inputDescrip.value = "";} 
        if (inpMonto){inpMonto.disabled = false;  inpMonto.value = 0;}
        if (cboConcepto){cboConcepto.disabled = false; cboConcepto.value = "Select";} 
      } 
      sincronizarEstadoControlesExon();
    })
    .verificarFormulaDepa(idDepa);
});

// Check 1: 🕒 Eliminar Moras Totales
document.getElementById('exon-moras-totales-check')?.addEventListener('change', function() {
  const idDepa = document.getElementById('exon-depa')?.value;

  if (this.checked) {
    // Validación de deuda existente

    // Advertencia de anulación si tenía exoneración previa
    if (tieneExoneracionPrevia) {
      const acepta = confirm(`⚠️ ATENCIÓN:\n\nEl departamento (${idDepa}) cuenta con una exoneración activa.\n\nAl condonar la mora total, la exoneración previa quedará sin efecto.\n\n¿Desea continuar?`);
      if (!acepta) {
        this.checked = false;
        return;
      }
    }

    // Desmarca los no compatibles (conserva 👮‍♂️)
    document.getElementById('exon-actual-moras-check').checked = false;
    document.getElementById('exon-moras-check').checked = false;
    document.getElementById('exon-eliminar-check').checked = false;
  }
  sincronizarEstadoControlesExon();
});

// Check 2: 👮‍♂️ Eliminar Multas Totales
document.getElementById('exon-multas-totales-check')?.addEventListener('change', function() {
  const idDepa = document.getElementById('exon-depa')?.value;

  if (this.checked) {
    // Desmarca los no compatibles (conserva 🕒)
    document.getElementById('exon-actual-moras-check').checked = false;
    document.getElementById('exon-moras-check').checked = false;
    document.getElementById('exon-eliminar-check').checked = false;
  }
  sincronizarEstadoControlesExon();
});

// Check 3: 📆 Eliminar Moras P. Actual
document.getElementById('exon-actual-moras-check')?.addEventListener('change', function() {
  if (this.checked) {
    document.getElementById('exon-moras-totales-check').checked = false;
    document.getElementById('exon-multas-totales-check').checked = false;
    document.getElementById('exon-moras-check').checked = false;
    document.getElementById('exon-eliminar-check').checked = false;
  }
  sincronizarEstadoControlesExon();
});

// Check 4: 🚩 Congelar Moras Definitivo
document.getElementById('exon-moras-check')?.addEventListener('change', function() {
  if (this.checked) {
    document.getElementById('exon-moras-totales-check').checked = false;
    document.getElementById('exon-multas-totales-check').checked = false;
    document.getElementById('exon-actual-moras-check').checked = false;
    document.getElementById('exon-eliminar-check').checked = false;
  }
  sincronizarEstadoControlesExon();
});

// Check 5: 🚫 Eliminar Exoneración Actual
document.getElementById('exon-eliminar-check')?.addEventListener('change', function() {
  if (this.checked) {
    document.getElementById('exon-moras-totales-check').checked = false;
    document.getElementById('exon-multas-totales-check').checked = false;
    document.getElementById('exon-actual-moras-check').checked = false;
    document.getElementById('exon-moras-check').checked = false;
    document.getElementById('exon-concepto').disabled = true;
    document.getElementById('exon-concepto').value = "MORAS";
    document.getElementById('exon-monto').disabled = true;
    document.getElementById('exon-moras-totales-check').disabled = true;
    document.getElementById('exon-multas-totales-check').disabled = true;
  }
  sincronizarEstadoControlesExon();
});

// Validar Deudas
document.getElementById('exon-concepto')?.addEventListener('change', function() {
  const cboDepa = document.getElementById('exon-depa');
  const idDepa  = cboDepa?.value || '';
  if (!idDepa) {
    if (this.value !== "Select") {
      alert("⚠️ Seleccione un Dpto. Valido");
      this.value = "Select";
    }
    return;
  }
  const deudaMora   = Number(deudasDepaModal.morNum) || 0;
  const deudaMulta  = Number(deudasDepaModal.mulNum) || 0;
  if (this.value === "MORAS" && deudaMora === 0) {
    alert(`ℹ️ El Dpto. ${idDepa} Actualmente no cuenta con Deuda de Moras.`);
    this.value = "Select";
  }
  if (this.value === "MULTAS" && deudaMulta === 0) {
    alert(`ℹ️ El Dpto. ${idDepa} Actualmente no cuenta con Deuda de Multas.`);
    this.value = "Select";
  }
  if (this.value === "MORAS&MULTAS" && (deudaMora === 0 || deudaMulta === 0)) {
    alert(`ℹ️ El concepto no aplica para el Dpto. ${idDepa} (debe registrar deuda activa en ambos rubros).`);
    this.value = "Select";
  }
});

// 3. Validaciones y guardado
async function validarYGuardarExon() {
  const depa = document.getElementById('exon-depa')?.value;
  if (!depa) {
    alert("⚠️ Por favor seleccione el Dpto. a procesar");
    return;
  }
  const chkMorTot = document.getElementById('exon-moras-totales-check')?.checked;
  const chkMulTot = document.getElementById('exon-multas-totales-check')?.checked;
  const chkPer    = document.getElementById('exon-actual-moras-check')?.checked;
  const chkCong   = document.getElementById('exon-moras-check')?.checked;
  const chkElim   = document.getElementById('exon-eliminar-check')?.checked;

  const concepto = document.getElementById('exon-concepto')?.value || 'Select';
  const monto = parseFloat(document.getElementById('exon-monto')?.value) || 0;
  const descrip = (document.getElementById('exon-descrip')?.value || '').trim();

  // Validación de montos manuales
  if (!chkElim && descrip.length < 6) {
    alert("⚠️ Ingrese el Sustento que indique el Motivo válido para la ejecución de esta acción (mínimo 6 caracteres).");
    document.getElementById('exon-descrip')?.focus();
    return;
  }

  // 2. Validación de montos para ajustes manuales
  const esCriterioRapido = chkMorTot || chkMulTot || chkPer || chkCong || chkElim;
  if (!esCriterioRapido) {
    if (concepto === "Select") {
      alert("⚠️ Seleccione el tipo de Exoneración que va a aplicar.");
      return;
    }
    if (monto <= 0) {
      alert("⚠️ Ingrese un Monto válido mayor a S/ 0.00.");
      return;
    }
    if (concepto === "MORAS" && monto > deudasDepaModal.morNum) {
      alert(`⚠️ El Monto a Exonerar NO puede ser Mayor a la Deuda Total de Moras que corresponde a S/ ${deudasDepaModal.morNum}`);
      return;
    }
    if (concepto === "MULTAS" && monto > deudasDepaModal.mulNum) {
      alert(`⚠️ El Monto a Exonerar NO puede ser Mayor a la Deuda Total de Multas que corresponde a S/ ${deudasDepaModal.mulNum}`);
      return;
    }
    if (concepto === "MORAS&MULTAS" && monto > (deudasDepaModal.mulNum + deudasDepaModal.morNum)) {
      alert(`⚠️ El Monto a Exonerar NO puede ser Mayor a la suma de la Deuda Total de Moras y Multas que corresponde a S/ ${deudasDepaModal.morNum + deudasDepaModal.mulNum}`);
      return;
    }
  }

  // 3. Mensajes de confirmación
  let mensajeAdvertencia = "⚠️ TENGA EN CUENTA QUE ESTA OPCIÓN NO PODRÁ DESHACERSE\n ℹ️→ Ud como operador asume la responsabilidad de ejecutar esta acción de no contar con una autorización previa para tal fin.";
  let mensajeConfirm = `Confirma que desea registrar la operación para el Dpto: ${depa}❓\n ℹ️→ Ud como operador asume la responsabilidad de ejecutar esta acción de no contar con una autorización previa para tal fin.`;

  if (chkElim) {
    mensajeConfirm = `Está seguro de ANULAR la exoneración activa del Departamento: ${depa}❓`;
  } else if (chkMorTot && chkMulTot) {
    mensajeConfirm = `Confirma la CONDONACIÓN TOTAL de Moras (S/ ${deudasDepaModal.morNum.toFixed(2)}) y Multas (S/ ${deudasDepaModal.mulNum.toFixed(2)}) al Dpto: ${depa}❓\n\n${mensajeAdvertencia}`;
  } else if (chkMorTot) {
    mensajeConfirm = `Confirma la CONDONACIÓN TOTAL de Moras por S/ ${deudasDepaModal.morNum.toFixed(2)} al Dpto: ${depa}❓\n\n${mensajeAdvertencia}`;
  } else if (chkMulTot) {
    mensajeConfirm = `Confirma la CONDONACIÓN TOTAL de Multas por S/ ${deudasDepaModal.mulNum.toFixed(2)} al Dpto: ${depa}❓\n\n${mensajeAdvertencia}`;
  } else if (chkPer) {
    mensajeConfirm = `Confirma exonerar la mora generada en el período actual al Dpto: ${depa}❓\n\n${mensajeAdvertencia}`;
  } else if (chkCong) {
    mensajeConfirm = `Confirma el CONGELAMIENTO PERMANENTE de moras${Number(morasDelPeriodo) > 0 ? ` (liquidando de inmediato S/ ${Number(morasDelPeriodo).toFixed(2)} ya acumulados este periodo)` : ''} para el Dpto: ${depa}❓\n\n${"ℹ️→ Ud como operador asume la responsabilidad de ejecutar esta acción de no contar con una autorización previa para tal fin."}`;
  } else if (concepto === "RECIBOS") {
    mensajeConfirm = `⚠️ ADVERTENCIA: ℹ️ Tenga en cuenta que esta opción generará una ORDEN DE ACREDITACIÓN DE SALDO POR S/ ${monto.toFixed(2)} A FAVOR en el RECIBO del Dpto: ${depa}.\n\nConfirma que desea registrar la operación❓\n${mensajeAdvertencia}`;
  } else if (concepto === "REINTEGRO") {
    mensajeConfirm = `⚠️ ADVERTENCIA: ℹ️ Tenga en cuenta que esta opción generará una ORDEN DE REINTEGRO DE SALDO POR S/ ${monto.toFixed(2)} A FAVOR en el RECIBO del Dpto: ${depa}.\n\nConfirma que desea registrar la operación❓\n${mensajeAdvertencia}`;
  }

  if (!confirm(mensajeConfirm)) return;

  const btnSave = document.getElementById('btn-save-exon');
  if (btnSave) { btnSave.disabled = true; btnSave.textContent = "⏳ Procesando..."; }

  const payload = {
    idDepa: depa,
    monto: monto,
    concepto: concepto,
    esExoneracionMora: chkCong,
    sinMoraActual: chkPer,
    esMorasTotales: chkMorTot,
    esMultasTotales: chkMulTot,
    esEliminar: chkElim,
    descrip: descrip
  };

  const user = window.usuarioActivo?.() || 'ADMIN';

  netRun()
    .withSuccessHandler(res => {
      if (btnSave) { btnSave.disabled = false; btnSave.textContent = "💾 Registrar Evento"; }

      if (!res || !res.ok) {
        alert(res?.error || "Error al procesar la exoneración.");
        return;
      }

      if (window.toast) toast(res.mensaje || "Operación completada con éxito.");
      cerrarModalExon();

      // Refrescar la tabla de Recibos
      if (typeof reloadRecibos === 'function') reloadRecibos();
    })
    .withFailureHandler(err => {
      if (btnSave) { btnSave.disabled = false; btnSave.textContent = "💾 Registrar Evento"; }
      alert("❌ Error de comunicación: " + (err.message || err));
    })
    .procesarGuardadoExon(payload, getAuthToken());
}


// 🎯 session de multas
function abrirModalMultas() {
  const modal = document.getElementById('modal-multas-sanciones');
  if (!modal) return;
  
  modal.style.display = 'flex';
  cerrarPanelMultaExistente();

  const selectDepa = document.getElementById('multas-depa');
  if (selectDepa && selectDepa.options.length <= 1) {
    const depas = (window.LISTAS?.depaIds) ? window.LISTAS.depaIds : [];
    selectDepa.innerHTML = '<option value="">Seleccione Departamento...</option>';
    depas.forEach(id => {
      let opt = document.createElement('option');
      opt.value = id;
      opt.textContent = id;
      selectDepa.appendChild(opt);
    });
  }
  
  // Limpiar campos
  const inpMonto = document.getElementById('multas-monto');
  if (inpMonto) inpMonto.value = "";
  
  if (selectDepa && selectDepa.value) {
    verificarMultaPreviaExistente();
  }
}

function cerrarModalMultas() {
  const modal = document.getElementById('modal-multas-sanciones');
  if (modal) modal.style.display = 'none';

  const selectDepa = document.getElementById('multas-depa');
  const inpMonto   = document.getElementById('multas-monto');
  if (selectDepa) selectDepa.value = "";
  if (inpMonto) inpMonto.value = "";

  cerrarPanelMultaExistente();
}

function cerrarPanelMultaExistente() {
  const panel = document.getElementById('panel-multa-existente');
  if (panel) panel.style.display = 'none';
  multasPreviasDepa = { multaInasist: 0, multaNormas: 0 };
}

// 🎯 CONSULTA EN VIVO: Detecta si ya tiene multa en ese rubro
function verificarMultaPreviaExistente() {
  const idDepa = document.getElementById('multas-depa')?.value;
  const tipo   = document.getElementById('multas-tipo')?.value;
  const panel  = document.getElementById('panel-multa-existente');

  if (!idDepa || !tipo) {
    cerrarPanelMultaExistente();
    return;
  }

  netRun()
    .withSuccessHandler(res => {
      if (!res || !res.ok) {
        cerrarPanelMultaExistente();
        return;
      }

      multasPreviasDepa.multaInasist = Number(res.multaInasist) || 0;
      multasPreviasDepa.multaNormas  = Number(res.multaNormas) || 0;

      const valorActual = (tipo === "MULTA_INASISTENC") 
        ? multasPreviasDepa.multaInasist 
        : multasPreviasDepa.multaNormas;

      if (valorActual > 0) {
        document.getElementById('lbl-multa-previa-valor').textContent = `S/ ${valorActual.toFixed(2)}`;
        if (panel) panel.style.display = 'block';
        
        const optSumar = document.getElementById('opt-multa-sumar');
        if (optSumar) optSumar.checked = true;

        actualizarPreviewCalculoMulta();
      } else {
        if (panel) panel.style.display = 'none';
      }
    })
    .withFailureHandler(err => {
      console.error("❌ Error de red:", err);
      cerrarPanelMultaExistente();
    })
    .api_consultarMultasDepa(idDepa, getAuthToken());
}

// 🎯 CÁLCULO DINÁMICO EN VIVO MIENTRAS EL OPERADOR ESCRIBE
function actualizarPreviewCalculoMulta() {
  const tipo = document.getElementById('multas-tipo')?.value;
  const montoInput = parseFloat(document.getElementById('multas-monto')?.value) || 0;
  
  const valorPrevio = (tipo === "MULTA_INASISTENC") 
    ? multasPreviasDepa.multaInasist 
    : multasPreviasDepa.multaNormas;

  const totalSumado = valorPrevio + montoInput;
  const lblSumar = document.getElementById('lbl-multa-preview-sumar');
  const lblReemplazar = document.getElementById('lbl-multa-preview-reemplazar');

  if (lblSumar) lblSumar.textContent = `(Nuevo total: S/ ${totalSumado.toFixed(2)})`;
  if (lblReemplazar) lblReemplazar.textContent = `(Nuevo total: S/ ${montoInput.toFixed(2)})`;
}

// 🎯 GUARDAR MULTA (Envía modo SUMAR o REEMPLAZAR al Backend)
async function validarYGuardarMulta() {
  const depa  = document.getElementById('multas-depa')?.value;
  const tipo  = document.getElementById('multas-tipo')?.value;
  const monto = document.getElementById('multas-monto')?.value;
  const btn   = document.getElementById('btn-save-multas');

  if (!depa || !tipo || !monto) {
    if (window.toast) toast("⚠️ Seleccione Departamento, Tipo y Monto.");
    return;
  }

  const montoNum = parseFloat(monto) || 0;
  if (montoNum <= 0) {
    alert("⚠️ Ingrese un monto mayor a S/ 0.00.");
    return;
  }

  // Detectar si el usuario eligió SUMAR o REEMPLAZAR
  const esSumar = document.getElementById('opt-multa-sumar')?.checked;
  const modo = esSumar ? 'SUMAR' : 'REEMPLAZAR';

  const valorPrevio = (tipo === "MULTA_INASISTENC") 
    ? multasPreviasDepa.multaInasist 
    : multasPreviasDepa.multaNormas;

  let mensajeConfirm = `❓ ¿Confirma registrar la multa por S/ ${montoNum.toFixed(2)} al Departamento ${depa}?`;

  if (valorPrevio > 0) {
    if (modo === 'SUMAR') {
      mensajeConfirm = `❓ ¿Confirma SUMAR S/ ${montoNum.toFixed(2)} a la multa existente de S/ ${valorPrevio.toFixed(2)} (Total acumulado: S/ ${(valorPrevio + montoNum).toFixed(2)}) para el Dpto ${depa}?`;
    } else {
      mensajeConfirm = `❓ ¿Confirma REEMPLAZAR la multa existente de S/ ${valorPrevio.toFixed(2)} con el nuevo valor de S/ ${montoNum.toFixed(2)} para el Dpto ${depa}?`;
    }
  }

  if (!confirm(mensajeConfirm)) return;

  const user = window.usuarioActivo?.() || 'ADMIN';
  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳ Procesando...";
  }

  const payload = {
    idDepa: depa,
    monto: montoNum,
    tipo: tipo,
    modo: modo,
    userAuth: user,
    authToken: getAuthToken()
  };

  netRun()
    .withSuccessHandler((res) => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "💾 Registrar Multa";
      }

      if (!res || !res.ok) {
        alert(res?.error || "Error al procesar la multa.");
        return;
      }

      if (window.toast) toast(res.mensaje || "Multa registrada correctamente.");
      cerrarModalMultas();

      // Refrescar tabla de recibos
      if (typeof reloadRecibos === 'function') reloadRecibos();
    })
    .withFailureHandler(err => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "💾 Registrar Multa";
      }
      alert("❌ Error en el Servidor: " + (err.message || err));
    })
    .procesarMultas(payload);
}

// ============================================================================
// 📍 MODAL DE CONFIGURACIONES GLOBALES Y CUOTAS EXTRAS
// ============================================================================
function abrirModalConfig() {
  const modal = document.getElementById('modal-configuraciones');
  if (!modal) return;
  
  modal.style.display = 'flex';

  // 1. Poblar el combo de días del 1 al 31 (si está vacío)
  const selDia = document.getElementById('config-dia-pago');
  if (selDia && selDia.options.length === 0) {
    for (let i = 1; i <= 20; i++) {
      let opt = document.createElement('option');
      opt.value = i;
      opt.textContent = `Día ${String(i).padStart(2, '0')}`;
      selDia.appendChild(opt);
    }
  }

  // 2. Poblar el combo de departamentos
  const selDepa = document.getElementById('config-depa');
  if (selDepa && selDepa.options.length <= 1) {
    const depas = (window.LISTAS?.depaIds) ? window.LISTAS.depaIds : [];
    selDepa.innerHTML = '<option value="">Seleccione Departamento...</option>';
    depas.forEach(id => {
      let opt = document.createElement('option');
      opt.value = id;
      opt.textContent = id;
      selDepa.appendChild(opt);
    });
  }

  // 3. Cargar valores actuales desde el servidor
  netRun()
    .withSuccessHandler(res => {
      if (res) {
        document.getElementById('config-dia-pago').value = res.diaLimite || 6;
        document.getElementById('config-fondo').value = Number(res.fondoContingencia || 0).toFixed(2);
        document.getElementById('config-porton-pct').value = res.portonPercent || 80;
        document.getElementById('config-exonerados-text').value = res.exonerados || "";
        
        const checkSinMora = document.getElementById('config-sin-mora-check');
        if (checkSinMora) {
          checkSinMora.checked = (res.sinMorasDia === true);
          toggleSinMora(checkSinMora.checked);
        }

        document.getElementById('config-cuota-extra').value = res.montoExtra > 0 ? Number(res.montoExtra).toFixed(2) : "";
        document.getElementById('config-descrip-cuota-extra').value = res.descripMontoExtra || "";

        // Si la cuota general vigente se repartió, avisarlo (montoExtra = parte por depa)
        const infoRep = document.getElementById('config-repartir-info');
        if (infoRep) {
          infoRep.dataset.vigente = res.totalRepartido > 0
            ? `Vigente: S/ ${Number(res.totalRepartido).toFixed(2)} repartidos entre todos (S/ ${Number(res.montoExtra).toFixed(2)} por departamento).`
            : '';
        }
        actualizarVistaRepartir();
      }
    })
    .obtenerConfiguracionesIniciales();
}

function cerrarModalConfig() {
  const modal = document.getElementById('modal-configuraciones');
  if (modal) modal.style.display = 'none';

  document.getElementById('config-cuota-extra').value = "";
  document.getElementById('config-descrip-cuota-extra').value = "";
  document.getElementById('config-todos-check').checked = false;
  document.getElementById('config-repartir-check').checked = false;
  document.getElementById('config-sin-mora-check').checked = false;
  document.getElementById('config-porton-check').checked = false;
  
  toggleCuotaExtra(false);
  toggleSinMora(false);
}

// Check: Aplicar Cuota a Todos
function toggleCuotaExtra(aplicarATodos) {
  const selDepa = document.getElementById('config-depa');
  const wrapDepa = document.getElementById('wrap-config-depa');
  const portonCheck = document.getElementById('config-porton-check');
  const pctInput = document.getElementById('config-porton-pct');

  if (aplicarATodos) {
    if (selDepa) { selDepa.disabled = true; selDepa.value = ""; }
    if (wrapDepa) wrapDepa.style.opacity = "0.4";
  } else {
    if (selDepa) selDepa.disabled = false;
    if (wrapDepa) wrapDepa.style.opacity = "1";
    if (portonCheck) portonCheck.checked = false;
    if (pctInput) pctInput.disabled = true;
  }

  // "Repartir" solo tiene sentido con TODOS y sin portón (el portón ya prorratea por su cuenta)
  const repChk = document.getElementById('config-repartir-check');
  if (repChk) {
    const permitido = aplicarATodos && !(portonCheck && portonCheck.checked);
    repChk.disabled = !permitido;
    if (!permitido) repChk.checked = false;
  }
  actualizarVistaRepartir();
}

// Cantidad real de departamentos: la misma lista que llena el combo de cuota individual (sin la opción vacía)
function cantDepasConfig() {
  const sel = document.getElementById('config-depa');
  return sel ? Math.max(0, sel.options.length - 1) : 0;
}

// Vista previa "S/ total ÷ N = S/ x por departamento" (informativa; el servidor es quien calcula el reparto real)
function actualizarVistaRepartir() {
  const info = document.getElementById('config-repartir-info');
  if (!info) return;
  const chk = document.getElementById('config-repartir-check');
  const total = Number(document.getElementById('config-cuota-extra')?.value) || 0;
  const n = cantDepasConfig();
  if (chk && chk.checked && total > 0 && n > 0) {
    info.textContent = `S/ ${total.toFixed(2)} ÷ ${n} dptos. = S/ ${(total / n).toFixed(2)} por departamento`;
  } else {
    info.textContent = info.dataset.vigente || '';
  }
}

// Check: Excluir Moras Diarias
function toggleSinMora(aplicaSinMoras) {
  const selDia = document.getElementById('config-dia-pago');
  const wrapDia = document.getElementById('wrap-dia-pago');
  
  if (aplicaSinMoras) {
    if (selDia) selDia.disabled = true;
    if (wrapDia) wrapDia.style.opacity = "0.4";
  } else {
    if (selDia) selDia.disabled = false;
    if (wrapDia) wrapDia.style.opacity = "1";
  }
}

// Check: Asignar cuota Mant. Correctivo Portón
function handlePortonToggle(checked) {
  const pctInput = document.getElementById('config-porton-pct');
  const todosCheck = document.getElementById('config-todos-check');

  if (pctInput) pctInput.disabled = !checked;
  if (checked && todosCheck) {
    todosCheck.checked = true;
    toggleCuotaExtra(true);
  } else if (!checked && todosCheck && todosCheck.checked) {
    toggleCuotaExtra(true); // sin portón, "Repartir" vuelve a estar disponible
  }
}

// Consultar cuota individual al elegir departamento
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('config-depa')?.addEventListener('change', function() {
    const idDepa = this.value;
    if (!idDepa) return;
    netRun()
      .withSuccessHandler(res => {
        if (res) {
          document.getElementById('config-cuota-extra').value = res.valorCuota > 0 ? Number(res.valorCuota).toFixed(2) : "";
          document.getElementById('config-descrip-cuota-extra').value = res.descriprCuota || "";
        } else {
          document.getElementById('config-cuota-extra').value = "";
          document.getElementById('config-descrip-cuota-extra').value = "";
        }
      })
      .withFailureHandler(err => {
        console.error("Error al obtener cuota individual:", err);
      })
      .obtenerConfiguracionIdDepa(idDepa);
  });
});

// Guardar configuración con validaciones y autenticación SuperAdmin
function guardarConfiguraciones(esConfirmacion = false, userCache = "", passCache = "") {
  const dia = document.getElementById('config-dia-pago')?.value || 6;
  const fondo = Number(document.getElementById('config-fondo')?.value) || 0;
  const cuota = Number(document.getElementById('config-cuota-extra')?.value) || 0; 
  let cuotaDescrip = (document.getElementById('config-descrip-cuota-extra')?.value || '').trim();
  const todos = document.getElementById('config-todos-check')?.checked || false;
  const sinMoras = document.getElementById('config-sin-mora-check')?.checked || false;
  const percent = Number(document.getElementById('config-porton-pct')?.value) || 80;
  const porton = document.getElementById('config-porton-check')?.checked || false;
  const repartir = (document.getElementById('config-repartir-check')?.checked || false) && todos && !porton;
  const depa = document.getElementById('config-depa')?.value || '';
  const exonerados = (document.getElementById('config-exonerados-text')?.value || '').trim();
  const btn = document.getElementById('btn-save-config');

  // 1. Validaciones previas
  if (!esConfirmacion) {
    if (!todos && cuota > 0 && !depa && !porton) {
      if (window.toast) toast("⚠️ Debe seleccionar un departamento o marcar 'Aplicar a Todos'.");
      return;
    }
    if (cuota > 0 && cuotaDescrip.length < 10) {
      if (window.toast) toast("⚠️ Ingrese una descripción de la cuota extra (mínimo 10 caracteres).");
      return;
    }
    const nDepas = cantDepasConfig();
    const textoConfirm = (repartir && cuota > 0 && nDepas > 0)
      ? `❓ ¿Desea aplicar la cuota extra de S/ ${cuota.toFixed(2)} REPARTIDA entre ${nDepas} departamentos (S/ ${(cuota / nDepas).toFixed(2)} c/u)?`
      : "❓ ¿Desea aplicar los cambios a la configuración contable y cuotas extras?";
    if (!confirm(textoConfirm)) return;
  }

  const userLabel = sessionStorage.getItem('AUTH_USER') || 'ADMIN';
  if (cuota <= 0) cuotaDescrip = "";

  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳ Validando...";
  }

  const restaurarBoton = () => {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "💾 Guardar Configuración";
    }
  };

  // 2. Ejecutar en el servidor
  netRun()
    .withSuccessHandler((res) => {
      if (res && res.ok === false && !res.requiereConfirmacion && !res.requiereAuth) {
        restaurarBoton();
        alert(res.mensaje || "⚠️ No se pudo completar la operación.");
        return;
      }

      // Requiere confirmación de borrado/reseteo
      if (res && res.requiereConfirmacion) {
        restaurarBoton();
        if (confirm(res.mensaje)) {
          guardarConfiguraciones(true, userCache, passCache);
        }
        return;
      }

      // Solicitar credenciales SuperAdmin
      if (res && res.requiereAuth) {
        restaurarBoton();
        const user = prompt("🛡️ 👤 Ingrese Usuario Administrador:");
        if (!user) return;
        const pass = prompt("🔑 Ingrese Contraseña de Seguridad:");
        if (!pass) return;

        guardarConfiguraciones(true, user, pass);
        return;
      }

      // Éxito final
      restaurarBoton();
      if (res && res.ok) {
        alert(res.mensaje || "✅ CONFIGURACIÓN APLICADA CON ÉXITO.");
        cerrarModalConfig();
        if (typeof reloadRecibos === 'function') reloadRecibos();
      }
    })
    .withFailureHandler(err => {
      restaurarBoton();
      alert("❌ Error: " + (err.message || err));
    })
    .superUsuario(
      userCache, passCache, dia, Math.abs(fondo), Math.abs(cuota), 
      cuotaDescrip.toUpperCase(), todos, depa, sinMoras, 
      porton, percent, exonerados, userLabel, esConfirmacion, repartir
    );
}

/* ====================================
COMUNA // (A1:N76) CLIENTES
api_Recibos_getData(params)
==================================== */
// --- Mapeo columnas por letra --> índice ---
const COL = { A:0, B:1, C:2, D:3, E:4, F:5, G:6, H:7, I:8, J:9, K:10, L:11, M:12, N:13 };
// --- Helpers de validación/formato ---
const clampLen = (str, max) => (str || '').toString().slice(0, max);
// Teléfono: acepta solo dígitos, 9 dígitos, y formatea 3-3-3
function normPhone(input){
  const digits = (input || '').replace(/\D+/g, '').slice(0, 9);
  return digits.replace(/(\d{3})(\d{3})(\d{0,3})/, (_,a,b,c) => c ? `${a}-${b}-${c}` : (b ? `${a}-${b}` : a));
}
// Acepta 1 o 2 teléfonos (9 dígitos c/u) separados por salto de línea
function formatPhones(raw){
  if (!raw) return '';
  const parts = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0,2);
  const cleaned = parts.map(normPhone).filter(p => p.length >= 11); // 999-999-999 => len 11
  return cleaned.join('\n');
}

function setupComuna(){
  const tbl = document.getElementById('tbl-clientes');
  if (!tbl) {
    console.warn('[Comuna] No existe #tbl-clientes');
    tbl.innerHTML = '<tbody><tr><td colspan="100" style="padding:20px; text-align:center;">⏳ Cargando datos seguros...</td></tr></tbody>';
    return;
  }
  // 1) COLGROUP (anchos fijos A..N)
  const COLW = [64,100,100,76,56,90,90,80,90,100,100,150,100,230]; // A..N
  const colgroup = document.createElement('colgroup');
  COLW.forEach(w => {
    const col = document.createElement('col');
    col.style.width = w + 'px';
    colgroup.appendChild(col);
  });
  // Limpiar y colocar colgroup
  tbl.replaceChildren();
  tbl.appendChild(colgroup);

  netRun()
    .withSuccessHandler(res => {
      if (!res) { toast?.('Sin respuesta de servidor'); return; }
      if (res.error) { console.error(res.error); toast?.('Error: '+res.error); return; }
      // Soporta res.header O res.headers (según cómo devuelva el GAS)
      const headers = res.header || res.headers;
      const rows    = res.rows;

      if (!Array.isArray(headers) || !Array.isArray(rows)) {
        console.error('[Comuna] Formato inválido. Esperaba {header(s):[], rows:[[]]}');
        toast?.('Formato de datos inválido');
        return;
      }

      // THEAD
      const thead = document.createElement('thead');
      const trh = document.createElement('tr');
      headers.forEach((h, i) => {
        const th = document.createElement('th');
        th.textContent = h ?? '';
        th.classList.add('col-' + String.fromCharCode(65 + i)); // A..N
        trh.appendChild(th);
      });
      thead.appendChild(trh);

      // TBODY
      const tbody = document.createElement('tbody');

      rows.forEach((row, rIdx) => {
        const sheetRow = rIdx + 1;    // A2 => 2
        if (sheetRow === 43) return;  // omite fila 44 DE LA HOJA
        const tr = document.createElement('tr');
        tr.dataset.sheetRow = String(sheetRow);

        row.forEach((cell, cIdx) => {
          const colLetter = String.fromCharCode(65 + cIdx); // A..N
          const td = document.createElement('td');
          td.classList.add('col-' + colLetter);
          let val = String(cell ?? '').trim();
          // recortes básicos
          if (['B','C','I'].includes(colLetter)) val = val.slice(0,20);
          else if (colLetter==='D') val = val.slice(0,9);
          else if (colLetter==='E') val = val.slice(0,2);
          else if (['F','G'].includes(colLetter)) val = val.slice(0,3);
          // columnas con clamp (2 líneas + tooltip)
          const CLAMP_COLS = new Set(['I','J','L','M','N']); // K va aparte

          // teléfonos J/M
          if (colLetter === 'J' || colLetter === 'M') {
            const nums = val.split(/\s+/).filter(Boolean);
            val = nums.map(n => n.replace(/(\d{3})(?=\d)/g,'$1 ')).join('\n');
          }
          if (colLetter === 'H') {
            if (val === 'PROPIETARIO')      td.classList.add('status-prop');
            else if (val === 'ALQUILADO')   td.classList.add('status-inq');
            else if (val === 'DESOCUPADO')  td.classList.add('status-des');
            td.textContent = val;
          }
          else if (colLetter === 'K') {
            const { shown, full } = displayForK(val);  // ← usa tu helper vigente
            const wrap = document.createElement('div');
            wrap.className = 'clamp2';
            wrap.textContent = shown;
            td.title = full;
            td.appendChild(wrap);
          }
          else if (CLAMP_COLS.has(colLetter)) {
            const wrap = document.createElement('div');
            wrap.className = 'clamp2';
            if (colLetter === 'M') wrap.style.whiteSpace = 'pre-line';
            wrap.textContent = val;
            td.title = val;
            td.appendChild(wrap);
          }
          else {
            td.textContent = val;
          }

          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });

      // Montaje
      tbl.appendChild(thead);
      tbl.appendChild(tbody);

      // Snapshot para edición
      if (Array.isArray(rows)) window.__comuna_snapshotRows__(rows);
    })
    .withFailureHandler(err => {
      console.error('api_comuna_getData error:', err);
      toast?.('Error al cargar Comuna');
    })
    .api_comuna_getData();
}

// Lógica para el buscador de la tabla
const searchInput = document.getElementById('comuna-search');

// ============================================================================
// 📍 CONTROLADOR MODAL NUEVO DEPARTAMENTO (COMUNAS)
// ============================================================================

function abrirModalNuevoDepa() {
  const modal = document.getElementById('modal-nuevo-depa');
  if (!modal) return;
  
  // Limpiar formulario y errores
  document.getElementById('formNuevoDepa')?.reset();
  const errBox = document.getElementById('nuevo-depa-error');
  if (errBox) errBox.style.display = 'none';

  const btn = document.getElementById('btn-save-nuevo-depa');
  if (btn) {
    btn.disabled = false;
    btn.textContent = '💾 Registrar Unidad';
  }

  modal.style.display = 'flex';
  document.getElementById('nuevo-depa-id')?.focus();
}

function cerrarModalNuevoDepa() {
  const modal = document.getElementById('modal-nuevo-depa');
  if (modal) modal.style.display = 'none';
}

// Auto-sugerir la torre al escribir el ID (ej: si escribe C101 -> Torre C)
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('nuevo-depa-id')?.addEventListener('input', function() {
    const val = this.value.trim().toUpperCase();
    const torreInput = document.getElementById('nuevo-depa-torre');
    if (torreInput && val.length > 0) {
      torreInput.value = val.charAt(0);
    }
  });
});

async function guardarNuevoDepartamento(e) {
  if (e) e.preventDefault();

  const errBox = document.getElementById('nuevo-depa-error');
  const btn = document.getElementById('btn-save-nuevo-depa');

  const payload = {
    depaId: document.getElementById('nuevo-depa-id')?.value,
    torre: document.getElementById('nuevo-depa-torre')?.value,
    nombres: document.getElementById('nuevo-depa-nombres')?.value,
    apellidos: document.getElementById('nuevo-depa-apellidos')?.value,
    dniCe: document.getElementById('nuevo-depa-dni')?.value,
    ocupante: document.getElementById('nuevo-depa-ocupante')?.value,
    estac1: document.getElementById('nuevo-depa-estac1')?.value,
    estac2: document.getElementById('nuevo-depa-estac2')?.value,
    tlf: document.getElementById('nuevo-depa-tlf')?.value,
    email: document.getElementById('nuevo-depa-email')?.value,
    familiarInquilino: document.getElementById('nuevo-depa-familiar')?.value,
    tlfContacto: document.getElementById('nuevo-depa-tlf-contacto')?.value,
    mascotas: document.getElementById('nuevo-depa-mascotas')?.value,
    observaciones: document.getElementById('nuevo-depa-obs')?.value
  };

  if (errBox) errBox.style.display = 'none';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ Creando en 4 Nodos...';
  }

  const restaurarBtn = () => {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '💾 Registrar Unidad';
    }
  };

  netRun()
    .withSuccessHandler(res => {
      restaurarBtn();

      if (!res || !res.ok) {
        if (errBox) {
          errBox.textContent = res?.error || "Error al crear el departamento.";
          errBox.style.display = 'block';
        } else {
          alert(res?.error || "Error al crear.");
        }
        return;
      }

      // Éxito: Cerrar modal y refrescar módulos
      alert(res.mensaje || "✅ Departamento creado con éxito.");
      cerrarModalNuevoDepa();

      // Refrescar tabla de Comunas
      if (typeof setupComuna === 'function') setupComuna();

      // Refrescar memoria global de departamentos y títulos
      if (typeof iniServicesDepas === 'function') iniServicesDepas();
    })
    .withFailureHandler(err => {
      restaurarBtn();
      if (errBox) {
        errBox.textContent = "❌ Error de conexión: " + (err.message || err);
        errBox.style.display = 'block';
      } else {
        alert("❌ Error: " + (err.message || err));
      }
    })
    .api_crearNuevoDepartamento(payload, getAuthToken());
}

searchInput?.addEventListener('input', function() {
    const searchTerm = this.value.toLowerCase().trim();
    const table = document.getElementById('tbl-clientes');
    const rows = table.querySelectorAll('tbody tr');

    rows.forEach(row => {
        // Obtenemos todo el texto de la fila (todas sus celdas combinadas)
        const rowText = row.textContent.toLowerCase();
        
        // Si el término de búsqueda está en el texto de la fila, se muestra, si no, se oculta
        if (rowText.includes(searchTerm)) {
            row.style.display = ""; // Muestra la fila
        } else {
            row.style.display = "none"; // Oculta la fila
        }
    });
});

/* 
   COMUNA – Edición B..N por ID (A) – CONSOLIDADO
*/

/** Constantes y reglas */
const COL_LETTERS = ['A','B','C','D','E','F','G','H','I','J','K','L','M','N'];
const EDITABLE_COLS = new Set(['B','C','D','E','F','G','H','I','J','K','L','M','N']); // B..N
// Opciones fijas para H (respetando tu ortografía exacta)
const H_OPTIONS = ['','PROPIETARIO','INQUILINO','DESOCUPADO'];
const MAXLEN = { B:20, C:20, D:9, E:2, F:3, G:3, I:20 };   // límites que ya usabas

/** Estado en memoria */
const COMUNA_SNAP = { rows: [], byId: new Map() };   // snapshot de datos
const PENDING = new Map(); // id -> { cells: {B:'...', C:'...'} }

/** Utilidades DOM */
const byId = id => document.getElementById(id);

/** Snapshot desde datos o desde el DOM (si no nos pasan filas) */
window.__comuna_snapshotRows__ = function(rowsOpt){
  COMUNA_SNAP.rows = [];
  COMUNA_SNAP.byId.clear();

  if (Array.isArray(rowsOpt) && rowsOpt.length){
    // rowsOpt: matriz A..N sin cabecera (A2:N…)
    COMUNA_SNAP.rows = rowsOpt.map(r => r.slice(0,14));
  } else {
    // reconstruir desde la tabla (menos preciso si hay formateos)
    const body = byId('tbl-clientes')?.tBodies?.[0];
    if (!body) return;
    for (const tr of body.rows){
      const row = COL_LETTERS.map((_,i) => (tr.cells[i]?.textContent ?? '').trim());
      COMUNA_SNAP.rows.push(row);
    }
  }

  // indexar por ID (col A)
  COMUNA_SNAP.rows.forEach((r, idx) => {
    const id = String(r[0] || '').trim();
    if (id) COMUNA_SNAP.byId.set(id, idx);
  });
};

/** Helper: mostrar/ocultar barra de guardar */
function refreshSavebar(){
  const bar = byId('comuna-savebar');
  if (!bar) return;
  bar.classList.toggle('show', PENDING.size > 0);
}

/** Helper: formateo teléfonos (J/M) solo para display */
function fmtPhonesForDisplay(v){
  const nums = String(v||'').split(/\s+/).filter(Boolean);
  return nums.map(n => n.replace(/(\d{3})(?=\d)/g,'$1 ')).join('\n');
}

/** Emails col K: 2 líneas máximo, cada email abreviado local@dom..  + tooltip completo */
function shortenEmail(email, maxLocal = 18, domainPrefix = 3){
  email = String(email || '').trim();
  const [local, domain = ''] = email.split('@');
  const l = local.length > maxLocal ? local.slice(0, maxLocal - 1) + '…' : local;
  const d = domain ? domain.slice(0, domainPrefix) + '..' : '';
  return domain ? `${l}@${d}` : l;
}
function displayForK(raw){
  const list = String(raw||'').split(/[\s,;]+/).filter(Boolean);
  const shown = list.slice(0,2).map(shortenEmail).join('\n'); // 2 líneas
  return { shown, full: list.join('\n') };
}

/** Pinta display en la celda según columna (sin tocar snapshot) */
function paintCell(td, colLetter, value){
  td.classList.remove('status-prop','status-inq','status-des');
  td.title = '';

  if (colLetter === 'J' || colLetter === 'M'){ // teléfonos
    const wrap = document.createElement('div');
    wrap.className = 'clamp2';
    wrap.style.whiteSpace = 'pre-line';
    wrap.textContent = fmtPhonesForDisplay(value);
    td.replaceChildren(wrap);
  } else if (colLetter === 'K'){ // emails
    const { shown, full } = displayForK(value);
    const wrap = document.createElement('div');
    wrap.className = 'clamp2';
    wrap.textContent = shown;
    td.title = full;
    td.replaceChildren(wrap);
  } else if (colLetter === 'H'){ // estado + color
    if (value === 'PROPIETARIO') td.classList.add('status-prop');
    else if (value === 'ALQUILADO') td.classList.add('status-inq');
    else if (value === 'DESOCUPADO') td.classList.add('status-des');
    td.textContent = value;
  } else {
    td.textContent = String(value ?? '');
  }
}

/** Abre un mini editor sobre la celda */
let editorEl = null;
let editingTd = null; 
function openEditor(td){
  const tr    = td.closest('tr');
  const table = byId('tbl-clientes');
  if (!tr || !table) return;

  const colIdx    = td.cellIndex;
  const colLetter = COL_LETTERS[colIdx];
  if (!EDITABLE_COLS.has(colLetter)) return;

  const id = (tr.cells[0]?.textContent || '').trim();
  if (!id) return;

  // Valor original desde snapshot (no el formateado del DOM)
  let rawVal = '';
  if (COMUNA_SNAP.byId.has(id)){
    const idx = COMUNA_SNAP.byId.get(id);
    rawVal = COMUNA_SNAP.rows[idx]?.[colIdx] ?? '';
  } else {
    rawVal = td.title || td.textContent || '';
  }

  // Cerrar editor anterior y limpiar highlight previo
  if (editorEl) { editorEl.remove(); editorEl = null; }
  if (editingTd) editingTd.classList.remove('cell-editing');

  // Marcar esta celda como “en edición”
  editingTd = td;
  editingTd.classList.add('cell-editing');

  // Construir editor flotante
  editorEl = document.createElement('div');
  editorEl.className = 'cell-editor';

  const box = document.createElement('div');
  box.className = 'cell-editor-box';

  const inputWrap = document.createElement('div');
  inputWrap.className = 'cell-editor-input';

  let input;
  if (colLetter === 'H'){
    input = document.createElement('select');
    H_OPTIONS.forEach(opt => {
      const o = document.createElement('option');
      o.value = o.textContent = opt;
      if ((rawVal || '').trim().toLowerCase() === opt.toLowerCase()) o.selected = true;
      input.appendChild(o);
    });
  } else if (['J','K','L','M','N','I'].includes(colLetter)){
    input = document.createElement('textarea');
    input.rows  = 3;
    input.value = rawVal;
  } else {
    input = document.createElement('input');
    input.type  = 'text';
    input.value = rawVal;
  }
  inputWrap.appendChild(input);

  const act = document.createElement('div');
  act.className = 'cell-editor-actions';

  const btnCancel = document.createElement('button');
  btnCancel.className = 'btn btn-redd';
  btnCancel.textContent = 'Cancelar';

  const btnOk = document.createElement('button');
  btnOk.className = 'btn-orange';
  btnOk.textContent = 'Aceptar';

  act.appendChild(btnCancel);
  act.appendChild(btnOk);

  box.appendChild(inputWrap);
  box.appendChild(act);
  editorEl.appendChild(box);
  document.body.appendChild(editorEl);

  // Posicionar debajo de la celda
  const r = td.getBoundingClientRect();
  editorEl.style.left = (window.scrollX + r.left)   + 'px';
  editorEl.style.top  = (window.scrollY + r.bottom + 6) + 'px';

  // Cerrar editor (única función close)
  const close = () => {
    editorEl?.remove();
    editorEl = null;
    editingTd?.classList.remove('cell-editing');
    editingTd = null;
  };

  btnCancel.onclick = close;

  btnOk.onclick = () => {
    let v = input.value ?? '';
    // clamp por columnas
    const lim = MAXLEN[colLetter];
    if (lim) v = String(v).slice(0, lim);

    const valorNuevoNorm = String(v).trim().toLowerCase();

    // --- VALIDACIÓN ESTRICTA DE DUPLICADOS PARA F y G o B,C,D,J,K,L,M ---
    if (colLetter === 'F' || colLetter === 'G') {
        if (valorNuevoNorm !== "") {
            let idEnConflicto = null;
            const idxF = 5; // Columna F
            const idxG = 6; // Columna G

            for (const [idExistente, idxFila] of COMUNA_SNAP.byId) {
                if (idExistente === id) continue;
                let valF = COMUNA_SNAP.rows[idxFila][idxF];
                let valG = COMUNA_SNAP.rows[idxFila][idxG];
                if (PENDING.has(idExistente)) {
                    const p = PENDING.get(idExistente).cells;
                    if (p['F'] !== undefined) valF = p['F'];
                    if (p['G'] !== undefined) valG = p['G'];
                }
                if (String(valF || '').trim().toLowerCase() === valorNuevoNorm || 
                    String(valG || '').trim().toLowerCase() === valorNuevoNorm) {
                    idEnConflicto = idExistente;
                    break; 
                }
            }

            if (idEnConflicto) {
                alert(`❌ ¡VALOR DUPLICADO!\n\nEl numero de ESTAC. "${v}" ya esta vinculado al DEPA-ID👉 ${idEnConflicto}.\n\n⚠️ No puede registrar un valor ya asignado.`);
                return;
            }
        }
    }

    // --- 2. VALIDACIÓN INDIVIDUAL ( D, J, K, L, M) ---
    const columnasIndividuales = {
        'D': 3, 'J': 9, 'K': 10, 'L': 11, 'M': 12
    };
    if (columnasIndividuales[colLetter] !== undefined) {
        if (valorNuevoNorm !== "") {
            const idxCol = columnasIndividuales[colLetter];
            let idEnConflicto = null;

            for (const [idExistente, idxFila] of COMUNA_SNAP.byId) {
                if (idExistente === id) continue;

                // Obtener valor actual de la columna específica
                let valExistente = COMUNA_SNAP.rows[idxFila][idxCol];

                // Verificar si hay cambios pendientes para esa celda
                if (PENDING.has(idExistente)) {
                    const p = PENDING.get(idExistente).cells;
                    if (p[colLetter] !== undefined) valExistente = p[colLetter];
                }

                if (String(valExistente || '').trim().toLowerCase() === valorNuevoNorm) {
                    idEnConflicto = idExistente;
                    break;
                }
            }
            if (idEnConflicto) {
               alert(`❌ ¡VALOR DUPLICADO!\n\nEl valor "${v}" ya existe en esta columna y hace referencia al DEPA-ID👉 ${idEnConflicto}.\n\n⚠️ No se permiten datos duplicados.`);
                return;
            }
        }
    }
    // --- FIN VALIDACIÓN ---

    // Pintar DOM según reglas
    paintCell(td, colLetter, v);
    // Marcar “dirty”
    td.classList.add('cell-dirty');
    // Stage pendiente por ID
    const current = PENDING.get(id) || { id, cells: {} };
    current.cells[colLetter] = v;
    PENDING.set(id, current);
    refreshSavebar();

    close();
  };

  // Atajos
  input.onkeydown = (e) => {
    if (e.key === 'Escape'){ e.preventDefault(); close(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's'){
      e.preventDefault(); btnOk.click();
    }
  };

  input.focus();
  if (input.select) input.select();
}

/** Listeners tabla y barra */
document.addEventListener('DOMContentLoaded', () => {
  const tbl = byId('tbl-clientes');
  if (tbl){
    tbl.addEventListener('dblclick', (ev) => {
      const td = ev.target.closest('td');
      if (!td || !td.parentElement) return;
      openEditor(td);
    });
  }
  byId('btnComunaSave')?.addEventListener('click', () => {
    if (!PENDING.size) return;
    const updates = Array.from(PENDING.values()).map(x => ({ id: x.id, cells: x.cells }));
    netRun()
      .withSuccessHandler(res => {
        if (res?.ok){
          toast?.('✅ Cambios guardados');
          PENDING.clear();
          refreshSavebar();
          document.querySelectorAll('#tbl-clientes td.cell-dirty').forEach(td => td.classList.remove('cell-dirty'));
        } else {
          alert('No se pudo guardar: ' + (res?.error || 'Error desconocido'));
        }
      })
      .withFailureHandler(err => alert('Error de red: ' + (err?.message || err)))
      .api_comuna_updateRows({ updates: updates }, getAuthToken());
  });

  byId('btnComunaDiscard')?.addEventListener('click', () => {
    if (!PENDING.size) return;
    if (!confirm('¿Descartar todos los cambios no guardados?')) return;
    PENDING.clear();
    refreshSavebar();
    setupComuna(); // recarga
  });

  // Inicial: por si quieres forzar que se oculte/actualice estado
  refreshSavebar();
});

// si queremos salir y no se ha gurdado los cambios
function hasUnsavedComuna(){ return PENDING && PENDING.size > 0; }
window.addEventListener('beforeunload', (e) => {
  if (!hasUnsavedComuna()) return;
  // Navegadores modernos requieren asignar returnValue para mostrar prompt
  e.preventDefault();
  e.returnValue = '';
});

function confirmLeaveComuna(){
  return confirm('Tienes cambios sin guardar en Comuna. ¿Descartar y salir?');
}

// Delegado global para enlaces/botones de navegación
document.addEventListener('click', (e) => {
  const el = e.target.closest(
    '.nav-link, [data-nav], [data-view], a[href^="#"], button[data-go]'
  );
  if (!el) return;

  if (hasUnsavedComuna()){
    // Si el usuario presiona CANCELAR (!confirmLeaveComuna)
    if (!confirmLeaveComuna()){
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      return false;
    } else {
      // Si aceptan salir, limpia estado visual opcionalmente:
      PENDING.clear();
      refreshSavebar();
      document.querySelectorAll('#tbl-clientes td.cell-dirty')
        .forEach(td => td.classList.remove('cell-dirty'));
    }
  }
}, true);

/* ===========================
   SERVICIOS HIST. – INFORMATIVO
   =========================== */
// Variable global para almacenar los datos temporalmente y poder filtrarlos localmente sin recargar
let cacheServicios = [];

/**
 * Llama al backend en GAS y trae los datos
 */
function cargarModuloServicios() {
  netRun()
    .withSuccessHandler(function(response) {
      if (response.success) {
        // La fila 2 de tu excel son los encabezados (Índice 0 de los datos devueltos)
        cacheServicios = response.datos;
        renderizarTablaServicios(cacheServicios);
      } else {
        alert("❌ Error al cargar servicios: " + response.error);
      }
    })
    .withFailureHandler(function(err) {
      alert("❌ Error crítico del servidor: " + err);
    })
    .api_Servicios_Hist();
}

/**
 * Renderiza los elementos en el DOM de forma óptima
 */
function renderizarTablaServicios(matrizDatos) {
  const tabla = document.getElementById("tabla-servicios");
  if (!tabla) return;

  const thead = tabla.querySelector("thead");
  const tbody = tabla.querySelector("tbody");
  thead.innerHTML = "";
  tbody.innerHTML = "";

  if (!matrizDatos || matrizDatos.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="empty-msg">No hay datos disponibles.</td></tr>`;
    return;
  }
  // 1. Encabezados
  const cabeceras = matrizDatos[0];
  let htmlHead = "<tr>";
  cabeceras.forEach((col, indexCol) => {
    const alignClass = indexCol === 0 ? "col-periodo" : "col-monto";
    htmlHead += `<th class="${alignClass}">${escapeHTML(col)}</th>`;
  });
  htmlHead += "</tr>";
  thead.innerHTML = htmlHead;

  // 2. Filas de datos
  const filasDeDatos = matrizDatos.slice(1).reverse();
  let htmlBody = "";

  filasDeDatos.forEach((fila, indexFila) => {
    const classFila = indexFila === 0 ? "row-latest" : "";
    htmlBody += `<tr class="${classFila}">`;

    fila.forEach((celda, indexCol) => {
      let valorTxt = (celda === "" || celda === null) ? "—" : celda;
      let esValorFaltante = false;

      // Formateo numérico a partir de la columna B
      if (indexCol >= 1 && celda !== "" && celda !== null) {
        const numero = Number(celda);
        if (!isNaN(numero)) {
          valorTxt = numero.toFixed(2);
          if (numero < 0.1) {
            esValorFaltante = true;
          }
        }
      }

      const valorSeguro = escapeHTML(valorTxt);
      const contenidoCelda = esValorFaltante
        ? `<span class="badge-missing">${valorSeguro}</span>`
        : valorSeguro;

      const alignClass = indexCol === 0 ? "col-periodo" : "col-monto";
      htmlBody += `<td class="${alignClass}">${contenidoCelda}</td>`;
    });

    htmlBody += "</tr>";
  });

  tbody.innerHTML = htmlBody;
}

/**
 * Filtra la caché en el cliente para no golpear al servidor en cada tecla pulsada
 */
function filtrarYMostrarServicios(termino) {
  if (!cacheServicios || cacheServicios.length === 0) return;
  // Mantenemos la cabecera fija (índice 0)
  const cabecera = cacheServicios[0];
  if (termino === "") {
    renderizarTablaServicios(cacheServicios);
    return;
  }
  // Filtramos el resto de filas
  const filasFiltradas = cacheServicios.slice(1).filter(fila => {
    return fila.some(celda => {
      if (celda === null || celda === "") return false;
      return celda.toString().toLowerCase().includes(termino);
    });
  });
  // Re-ensamblamos matriz con su cabecera para renderizar
  renderizarTablaServicios([cabecera, ...filasFiltradas]);
}

// ================   INICIALIZACION BLOQUE CONSOLIDACION MENSUAL   ===========
// 📍 CONTROLADOR DEL BOTÓN CONSOLIDAR (VALIDACIONES + AUTH + CONSOLA)
// ============================================================================
async function iniciarFlujoConsolidacion() {
  if (window.toast) toast("⏳ Validando Solicitud...");

  // 1. Verificación inicial de fecha, duplicidad y servicios
  netRun()
    .withSuccessHandler(async (resPre) => {
      if (!resPre) return;

      // A) Bloqueo por fecha o duplicidad
      if (!resPre.ok && resPre.mensaje) {
        alert(resPre.mensaje);
        return;
      }

      // B) Advertencia de Servicios Faltantes (Continúa solo si el usuario acepta)
      if (resPre.serviciosFaltantes && resPre.serviciosFaltantes.length > 0) {
        const listaTxt = resPre.serviciosFaltantes.map(s => `  • Falta registrar: ${s}`).join('\n');
        const advertencia = `⚠️ ATENCIÓN: Se Detectaron Servicios sin registrar para el Período ${resPre.periodo}:\n\n${listaTxt}\n\nSi Continua ahora, estos rubros quedarán en S/ 0.00 en los recibos.\n\n¿Desea continuar de todas maneras?`;
        
        if (!confirm(advertencia)) {
          if (window.toast) toast("Operación cancelada por el usuario.");
          return;
        }
      }

      // C) Solicitud de Credenciales de SuperAdmin
      const userAdmin = prompt(`🛡️ VALIDACION DE SEGURIDAD 🛡️\n\nPeríodo: ${resPre.periodo}\n\n 👤 Ingrese User_Admin:`);
      if (!userAdmin) return;

      const passAdmin = prompt(`🔑 Ingrese Password 🔏:`);
      if (!passAdmin) return;

      // D) Validación final de autenticación
      netRun()
        .withSuccessHandler((resAuth) => {
          if (!resAuth.ok || resAuth.tipoError === "AUTH_FAILED") {
            alert(resAuth.mensaje || "🔒 Acceso denegado.");
            return;
          }

          // Si pasó todas las pruebas, abrimos la consola y arrancamos
          abrirModalCierreMes();
        })
        .withFailureHandler(err => alert("Error validando autenticación: " + err))
        .validarPreConsolidacion(userAdmin, passAdmin);
    })
    .withFailureHandler(err => alert("Error en validación previa: " + err))
    .validarPreConsolidacion("", "");
}

// ============================================================================
// 📍 CONSOLA DE CIERRE MENSUAL (FUNCIONES DEL MODAL Y EJECUCIÓN) emitir 74 recibos
// ============================================================================

function abrirModalCierreMes() {
  const modal = document.getElementById('modal-cierre-mes');
  if (!modal) {
    alert("❌ No se encontró el elemento modal-cierre-mes en el HTML.");
    return;
  }

  const hoy = new Date();
  const meses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const periodoTxt = document.getElementById('cierre-periodo-tag');
  if (periodoTxt) {
    periodoTxt.textContent = `ℹ️ Período a Consolidar: ${meses[hoy.getMonth()].toUpperCase()} - ${hoy.getFullYear()}`;
  }
  
  // Reset de la barra, porcentaje y terminal
  const bar = document.getElementById('cierre-bar');
  const pct = document.getElementById('cierre-progreso-pct');
  const term = document.getElementById('cierre-terminal');
  
  if (bar) bar.style.width = '0%';
  if (pct) pct.textContent = '0%';
  if (term) term.innerHTML = '>ℹ️ Sistema listo y esperando orden para iniciar...';
  
  for (let i = 1; i <= 6; i++) {
    const el = document.getElementById(`chk-etapa-${i}`);
    if (el) { 
      el.style.color = '#94a3b8'; 
      const icono = el.querySelector('i');
      if (icono) icono.className = 'fa-regular fa-circle'; 
    }
  }

  const btnEjecutar = document.getElementById('btn-ejecutar-cierre');
  if (btnEjecutar) {
    btnEjecutar.disabled = false;
    btnEjecutar.textContent = '⚡ Iniciar Proceso';
  }

  modal.style.display = 'flex';
}

function logTerminal(msg) {
  const term = document.getElementById('cierre-terminal');
  if (!term) return;
  const time = new Date().toTimeString().split(' ')[0];
  term.innerHTML += `<br>> [${time}] ${escapeHTML(msg)}`;
  term.scrollTop = term.scrollHeight;
}

function marcarEtapa(num, estado) {
  const el = document.getElementById(`chk-etapa-${num}`);
  if (!el) return;
  const icono = el.querySelector('i');
  if (estado === 'ok') {
    el.style.color = '#10b981';
    if (icono) icono.className = 'fa-solid fa-circle-check';
  } else if (estado === 'loading') {
    el.style.color = '#38bdf8';
    if (icono) icono.className = 'fa-solid fa-spinner fa-spin';
  }
}

// Función auxiliar para impedir que cierren la pestaña del navegador por error
function impedirSalidaNavegador(e) {
  e.preventDefault();
   e.returnValue = '⚠️ Espere Mientras Termina el Proceso de Consolidación de Datos.';
  return e.returnValue;
}

async function ejecutarProcesoCierreCompleto() {
  const btn = document.getElementById('btn-ejecutar-cierre');
  const btnCancel = document.getElementById('btn-cancelar-cierre');
  const btnCloseX = document.getElementById('btn-cerrar-modal-cierre');
  const bannerAlerta = document.getElementById('cierre-alerta-banner');
  const bar = document.getElementById('cierre-bar');
  const pct = document.getElementById('cierre-progreso-pct');

  // Tu mensaje de confirmación original
  if (!confirm("⚠️ ATENCIÓN: Se Procesará el Consolidado del Período Actual y se Emitiran el Total de Recibos de Cobro.\n\nEsta Acción no Podrá Deshaserce,  Desea continuar❓")) return;

  // 1. Activar protecciones y mostrar banner de advertencia en vivo
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ Procesando...';
  }
  if (btnCancel) btnCancel.style.display = 'none';
  if (btnCloseX) btnCloseX.style.display = 'none';
  if (bannerAlerta) bannerAlerta.style.display = 'flex';

  window.addEventListener('beforeunload', impedirSalidaNavegador);
  const user = window.usuarioActivo();
  const authTokenConsolidacion = getAuthToken();

  try {
    // -------------------------------------------------------------
    // ETAPA 1: COMPILAR DATOS
    // -------------------------------------------------------------
    marcarEtapa(1, 'loading');
    logTerminal("1: Compilando Depas_ID en DB...");

    const depas = await new Promise((resolve, reject) => {
      netRun().withSuccessHandler(resolve).withFailureHandler(reject).getGlobalRangeDepa();
    });

    if (!depas || depas.length === 0) throw new Error("Fallo al obtener lista de Propietarios.");
    marcarEtapa(1, 'ok');
    if (bar) bar.style.width = '10%';
    if (pct) pct.textContent = '10%';
    logTerminal(`Validados ${depas.length} Depas_ID.`);

    // -------------------------------------------------------------
    // ETAPAS 2 y 3: CREAR HOJA SHEETS Y CONTENEDOR DRIVE
    // -------------------------------------------------------------
    marcarEtapa(2, 'loading');
    marcarEtapa(3, 'loading');
    logTerminal("Creación File Datos Históricos y Contenedor Drive...");

    const resInicio = await new Promise((resolve, reject) => {
      netRun()
        .withSuccessHandler(resolve)
        .withFailureHandler(reject)
        .consolidar_iniciar(authTokenConsolidacion);
    });

    if (!resInicio || !resInicio.ok) throw new Error(resInicio?.error || "Fallo en Creación File Datos Históricos y Contenedor Drive");

    marcarEtapa(2, 'ok');
    marcarEtapa(3, 'ok');
    if (bar) bar.style.width = '25%';
    if (pct) pct.textContent = '25%';
    logTerminal(`BackUp Sheet Histórico y Contenedor Drive "${resInicio.folderName}" Creados con éxito.`);

    // -------------------------------------------------------------
    // ETAPA 4: GENERAR REPORTE GENERAL (PDF EN DRIVE)
    // -------------------------------------------------------------
    marcarEtapa(4, 'loading');
    logTerminal("Generando Reporte General...");

    const resRepGen = await new Promise((resolve, reject) => {
      netRun()
        .withSuccessHandler(resolve)
        .withFailureHandler(reject)
        .consolidar_generarReporteGeneral(resInicio.folderId, user, authTokenConsolidacion);
    });

    if (!resRepGen || !resRepGen.ok) throw new Error(resRepGen?.error || "Fallo al generar Reporte General");
    marcarEtapa(4, 'ok');
    if (bar) bar.style.width = '35%';
    if (pct) pct.textContent = '35%';
    logTerminal("Reporte General Creado y Archivado en Drive.");

    // -------------------------------------------------------------
    // ETAPA 5: GENERAR LISTA DE DEUDORES (PDF EN DRIVE)
    // -------------------------------------------------------------
    marcarEtapa(5, 'loading');
    logTerminal("Generando Lista de Deudores...");

    const resDeudas = await new Promise((resolve, reject) => {
      netRun()
        .withSuccessHandler(resolve)
        .withFailureHandler(reject)
        .consolidar_generarReporteDeudas(resInicio.folderId, user, 15, authTokenConsolidacion);
    });

    if (!resDeudas || !resDeudas.ok) throw new Error(resDeudas?.error || "Fallo al generar Lista Deudores");
    marcarEtapa(5, 'ok');
    if (bar) bar.style.width = '45%';
    if (pct) pct.textContent = '45%';
    logTerminal("Lista de Deudores Creada y Archivada en Drive.");

    // -------------------------------------------------------------
    // ETAPA 6: ARCHIVAR RECIBOS POR LOTES (Chunks de 10)
    // -------------------------------------------------------------
    marcarEtapa(6, 'loading');
    const chunkSize = 10;
    const totalChunks = Math.ceil(depas.length / chunkSize);

    for (let i = 0; i < totalChunks; i++) {
      const lote = depas.slice(i * chunkSize, (i + 1) * chunkSize);
      logTerminal(`Procesando Lote ${i + 1}/${totalChunks} (Dptos: ${lote.join(', ')})...`);

      const resLote = await new Promise((resolve, reject) => {
        netRun()
          .withSuccessHandler(resolve)
          .withFailureHandler(reject)
          .consolidar_procesarLote(lote, resInicio.folderId, authTokenConsolidacion);
      });

      if (!resLote || !resLote.ok) throw new Error(`Fallo en Lote de Recibos: ${i + 1}: ` + resLote?.error);

      const avanceLotes = 45 + Math.round(((i + 1) / totalChunks) * 35);
      if (bar) bar.style.width = `${avanceLotes}%`;
      if (pct) pct.textContent = `${avanceLotes}%`;
      logTerminal(`Lote ${i + 1}/${totalChunks} Cargados en Drive.`);
    }

    marcarEtapa(6, 'ok');
    if (bar) bar.style.width = '80%';
    if (pct) pct.textContent = '80%';

    // -------------------------------------------------------------
    // ETAPAS 7 y 8: RESTABLECER SALDOS, CUOTAS Y CONSOLIDAR DB
    // -------------------------------------------------------------
    marcarEtapa(7, 'loading');
    marcarEtapa(8, 'loading');
    logTerminal("Fase de Serializacion, Restauración de Temporales, Inicialización de Periodo,  Consolidado de Saldos & Mov. Bancarios se Realizaron Correctamente...");

    const resFinal = await new Promise((resolve, reject) => {
      netRun()
        .withSuccessHandler(resolve)
        .withFailureHandler(reject)
        .consolidar_finalizar(authTokenConsolidacion);
    });

    if (!resFinal || !resFinal.ok) throw new Error(resFinal?.error || "Fallo en Fase Final");

    marcarEtapa(7, 'ok');
    marcarEtapa(8, 'ok');
    if (bar) bar.style.width = '100%';
    if (pct) pct.textContent = '100%';
    logTerminal("🎉 ¡CONSOLIDADO EXITOSO! Valores & Cuotas Restablecidos AL 100% .");

    // 2. Banner cambia a verde de éxito
    if (bannerAlerta) {
      bannerAlerta.style.background = 'rgba(16, 185, 129, 0.15)';
      bannerAlerta.style.borderColor = '#10b981';
      bannerAlerta.style.borderLeftColor = '#10b981';
      bannerAlerta.style.color = '#a7f3d0';
      bannerAlerta.innerHTML = `
        <i class="fa-solid fa-circle-check" style="font-size: 1.4rem; color: #10b981;"></i>
        <div>
          <strong style="color: #34d399; font-size: 0.85rem; display: block;">✅ PROCESO CULMINADO CON ÉXITO</strong>
          <span>Todos los Registros, Saldos y Recibos han sido Procesados. Puede cerrar este panel con seguridad.</span>
        </div>`;
    }

    if (btn) btn.textContent = '✅ Estado: FINALIZADO';
    if (btnCancel) {
      btnCancel.style.display = 'inline-block';
      btnCancel.disabled = false;
      btnCancel.textContent = 'Cerrar Panel';
    }
    if (btnCloseX) btnCloseX.style.display = 'block';

    if (window.toast) toast("🎉 Proceso Completado");

  } catch (err) {
    console.error("Error en cierre:", err);
    logTerminal(`❌ ERROR CRÍTICO: ${err.message || err}`);
    if (btn) {
      btn.textContent = '⚠️ Reintentar Cierre';
      btn.disabled = false;
    }
    if (btnCancel) {
      btnCancel.style.display = 'inline-block';
      btnCancel.disabled = false;
    }
    if (btnCloseX) btnCloseX.style.display = 'block';
    alert("❌ Ocurrió un problema durante el cierre: " + (err.message || err));
  } finally {
    window.removeEventListener('beforeunload', impedirSalidaNavegador);
  }
}

/* ===========================
   EVENTOS LOGGER. – INFORMATIVO
   =========================== */
/**
 * Consulta la base de datos y renderiza la tabla de Eventos del Sistema
 */
function cargarEventosLogger() {
  const tbl = document.getElementById('tbl-eventos');
  if (!tbl) return;

  // Estado de carga visual
  tbl.innerHTML = `
    <tbody>
      <tr>
        <td colspan="5" style="text-align:center; padding:20px; color:#A4E3FF;">
          <i class="fa-solid fa-spinner fa-spin" style="margin-right:8px;"></i> Cargando registro de eventos...
        </td>
      </tr>
    </tbody>`;

  netRun()
  .withSuccessHandler((data) => {
      // Guardar en caché y renderizar de más reciente a más antiguo
      window.eventosCache = Array.isArray(data) ? data.reverse() : [];
      aplicarFiltrosEventos();
    })
    .withFailureHandler((err) => {
      tbl.innerHTML = `<tbody><tr><td colspan="5" style="text-align:center; color:#fca5a5; padding:15px;">❌ Error al cargar logs: ${escapeHTML(String(err.message || err))}</td></tr></tbody>`;
    })
    .api_LOGGER_LOG_Firebase();
}

/**
 * Extrae el módulo base (ej. "DATABANK") del campo "3-MODULO" (ej. "DATABANK - api_banco_setM3()")
 */
function obtenerModuloBaseEvento(item) {
  return String(item["3-MODULO"] || '').split(' - ')[0].trim();
}

/**
 * Aplica los checkbox de filtro por módulo + la búsqueda de texto sobre window.eventosCache
 * y renderiza el resultado.
 */
function aplicarFiltrosEventos() {
  const chkAguas     = document.getElementById('chk-eventos-aguas');
  const chkDatabank  = document.getElementById('chk-eventos-databank');
  const chkControlOp = document.getElementById('chk-eventos-controlop');
  const chkTodos     = document.getElementById('chk-eventos-todos');
  const cache = window.eventosCache || [];

  let resultado;
  if (!chkAguas || !chkDatabank || !chkControlOp || !chkTodos || chkTodos.checked) {
    resultado = cache;
  } else {
    resultado = cache.filter(item => {
      const modulo = obtenerModuloBaseEvento(item);
      if (chkAguas.checked && modulo === 'AGUAS') return true;
      if (chkControlOp.checked && modulo === 'CONTROL&OP') return true;
      if (chkDatabank.checked && modulo === 'DATABANK') {
        const esConsultaAutomatica = String(item["3-MODULO"] || '').includes('api_banco_getDashboardData()');
        return !esConsultaAutomatica;
      }
      return false;
    });
  }

  const term = (document.getElementById('eventos-search')?.value || '').trim().toLowerCase();
  if (term) {
    resultado = resultado.filter(item => {
      const txtFecha  = String(item["1-FECHA"] || '').toLowerCase();
      const txtUser   = String(item["2-USER"] || '').toLowerCase();
      const txtModulo = String(item["3-MODULO"] || '').toLowerCase();
      const txtEvento = String(item["4-EVENTO"] || '').toLowerCase();
      return txtFecha.includes(term) || txtUser.includes(term) || txtModulo.includes(term) || txtEvento.includes(term);
    });
  }

  renderTablaEventos(resultado);
}

/**
 * Engancha los checkbox de filtro: TODOS es excluyente respecto a los otros 3,
 * que a su vez se pueden combinar libremente entre sí.
 */
function inicializarFiltrosEventos() {
  const chkAguas     = document.getElementById('chk-eventos-aguas');
  const chkDatabank  = document.getElementById('chk-eventos-databank');
  const chkControlOp = document.getElementById('chk-eventos-controlop');
  const chkTodos     = document.getElementById('chk-eventos-todos');
  if (!chkAguas || !chkDatabank || !chkControlOp || !chkTodos) return;

  const chksModulo = [chkAguas, chkDatabank, chkControlOp];

  chksModulo.forEach(chk => {
    chk.addEventListener('change', () => {
      if (chk.checked) chkTodos.checked = false;
      aplicarFiltrosEventos();
    });
  });

  chkTodos.addEventListener('change', () => {
    if (chkTodos.checked) {
      chksModulo.forEach(c => c.checked = false);
    }
    aplicarFiltrosEventos();
  });
}

/**
 * Pinta la estructura de la tabla con los datos del array
 */
function renderTablaEventos(lista) {
  const tbl = document.getElementById('tbl-eventos');
  if (!tbl) return;

  const thead = `
    <thead>
      <tr>
        <th style="width:140px;">📅 FECHA</th>
        <th style="width:120px;">👤 USUARIO</th>
        <th style="width:200px;">⚙️ MÓDULO</th>
        <th>📜 EVENTO / DETALLE</th>
        <th style="width:90px; text-align:center;">ESTADO</th>
      </tr>
    </thead>`;

  if (!lista || lista.length === 0) {
    tbl.innerHTML = thead + `<tbody><tr><td colspan="5" style="text-align:center; padding:15px;">No hay eventos registrados.</td></tr></tbody>`;
    return;
  }

  const tbody = lista.map(item => {
    const fecha  = escapeHTML(item["1-FECHA"] || '—');
    const user   = escapeHTML(item["2-USER"] || '—');
    const modulo = escapeHTML(item["3-MODULO"] || '—');
    const evento = escapeHTML(item["4-EVENTO"] || '—');
    const status = escapeHTML(item["5-STATUS"] || '—');

    return `
      <tr>
        <td style="white-space:nowrap; font-weight:600;">${fecha}</td>
        <td style="white-space:nowrap;">${user}</td>
        <td><small style="color:#a5f3fc;">${modulo}</small></td>
        <td style="word-break:break-word;">${evento}</td>
        <td style="text-align:center;">${status}</td>
      </tr>`;
  }).join('');

  tbl.innerHTML = thead + `<tbody>${tbody}</tbody>`;
}

// Escuchador para búsqueda en tiempo real sobre la caja de texto
document.addEventListener('DOMContentLoaded', () => {
  const inputSearch = document.getElementById('eventos-search');
  if (inputSearch) {
    inputSearch.addEventListener('input', () => aplicarFiltrosEventos());
  }
  inicializarFiltrosEventos();
  // 🚀 Carga los eventos de Firebase en segundo plano al abrir la app
  cargarEventosLogger();
});


/* ====================================================================
   Helpers UI genéricos (añaden estilo sin re-render de tu tabla actual)
   ==================================================================== */
// =========================================================================
// BLOQUE ÚNICO DE INICIALIZACIÓN DE LA APLICACIÓN
// =========================================================================
document.addEventListener('DOMContentLoaded', () => {

  // 1. Reloj y Control de Expiración de Sesión
  const tz = 'America/Lima';
  const timeFmt = new Intl.DateTimeFormat('es-PE', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false, timeZone: tz
  });
  const dateFmt = new Intl.DateTimeFormat('es-PE', {
    weekday: 'short', day: '2-digit', month: 'short', year: 'numeric',
    timeZone: tz
  });

  const updateClocks = () => {
    const token = getAuthToken();
    if (token && typeof isSessionExpired === 'function' && isSessionExpired()) {
      if (typeof cerrarSesion === 'function') {
        cerrarSesion();
      } else {
        clearAuth();
        const loginScreen = document.getElementById("login-screen");
        if (loginScreen) loginScreen.style.display = "flex";
      }
      return;
    }

    const now = new Date();
    const text = `${dateFmt.format(now)} · ${timeFmt.format(now)}`;
    document.querySelectorAll('.clock-24h').forEach(el => { el.textContent = text; });

    const estadoActual = (typeof prev !== 'undefined') ? prev : 'IDLE';
    if (estadoActual === 'BUSY') return;

    if (typeof statusLabel === 'function') {
      const textoActualizado = statusLabel('IDLE');
      const pill = document.getElementById('netStatePill');
      if (pill) {
        pill.textContent = textoActualizado;
        pill.classList.remove('busy');
        pill.classList.add('idle');
      }
      const srv = document.getElementById('srvStatus');
      if (srv) {
        srv.className = 'srv-badge srv-idle';
        const t = srv.querySelector('.txt');
        if (t) t.textContent = textoActualizado;
      }
    }
  };

  if (window.__clockInterval) clearInterval(window.__clockInterval);
  updateClocks();
  window.__clockInterval = setInterval(updateClocks, 1000);

  // 2. Verificación de Sesión al cargar
  const token = typeof getAuthToken === 'function' ? getAuthToken() : null;
  const sesionValida = !!(token && typeof isSessionExpired === 'function' && !isSessionExpired());

  if (sesionValida) {
    if (typeof mostrarAplicacion === 'function') mostrarAplicacion();
  } else {
    if (typeof clearAuth === 'function') clearAuth();
  }

  // 3. Modales y Vistas Iniciales
  verificarModoMantenimiento(); // Pública: no requiere sesión, se puede mostrar siempre
  vigilarMantenimiento();
  setupFullscreen();
  setupMobileSidebar();
  setupSearch();

  // 🔒 Todo lo que sigue llama a funciones protegidas del backend — solo
  // tiene sentido ejecutarlo si hay una sesión real. Si no hay sesión ahora,
  // initApp() se disparará solo al loguearte (ver mostrarAplicacion()).
  if (sesionValida) {
    initApp();
  }


  // 4. Modales y Navegación (Corregidas las llamadas de cierre)
  document.getElementById('btnFormClose')?.addEventListener('click', closeContometrosForm);
  document.getElementById('btnBancoFormClose')?.addEventListener('click', closeBancoForm);
  document.getElementById('banco-refresh')?.addEventListener('click', reloadPage);
  document.getElementById('banco-buscar')?.addEventListener('click', refreshBanco);
  document.getElementById('recibos-refresh')?.addEventListener('click', reloadRecibos);
  document.getElementById('servicios-refresh')?.addEventListener('click', cargarModuloServicios);
  document.getElementById('multas-depa')?.addEventListener('change', verificarMultaPreviaExistente);
  document.getElementById('multas-tipo')?.addEventListener('change', verificarMultaPreviaExistente);
  document.getElementById('multas-monto')?.addEventListener('input', actualizarPreviewCalculoMulta);
  document.getElementById('opt-multa-sumar')?.addEventListener('change', actualizarPreviewCalculoMulta);
  document.getElementById('opt-multa-reemplazar')?.addEventListener('change', actualizarPreviewCalculoMulta);
  document.getElementById('comuna-refresh')?.addEventListener('click', setupComuna);
  document.getElementById('cons-buscar')?.addEventListener('click', cons_consultar);
  document.getElementById('btn-ver-recibo')?.addEventListener('click', cons_abrirReciboPDF);
  document.getElementById('btn-recibo-curso')?.addEventListener('click', cons_ReciboActualPDF);
  document.getElementById('btn-consolidar-periodo')?.addEventListener('click', iniciarFlujoConsolidacion);
  document.getElementById('btn-ejecutar-cierre')?.addEventListener('click', ejecutarProcesoCierreCompleto);
  document.getElementById('btn-cancelar-cierre')?.addEventListener('click', () => {
  document.getElementById('modal-cierre-mes').style.display = 'none';

  });
  document.getElementById('btn-cerrar-modal-cierre')?.addEventListener('click', () => {
    document.getElementById('modal-cierre-mes').style.display = 'none';
  });
  document.getElementById('servicios-search')?.addEventListener('input', (e) => {
    const termino = e.target.value.toLowerCase().trim();
    filtrarYMostrarServicios(termino);
  });

  // 5. Recarga de Contómetros
  document.getElementById('btnRecargarConto')?.addEventListener('click', () => {
    const b = document.getElementById('btnRecargarConto');
    const old = b.textContent;
    b.disabled = true;
    b.textContent = 'Actualizando...';
    try {
      contometros_loadStyled({}, data => {
        contometros_renderStyled(data);
        b.disabled = false;
        b.textContent = old;
      });
    } catch (e) {
      b.disabled = false;
      b.textContent = old;
      alert(e);
    }
  });

  // 6. Botones de Reportes
  document.getElementById('btnRepGen')?.addEventListener('click', async () => {
    const btn = document.getElementById('btnRepGen');
    const linksDiv = document.getElementById('reportLinks');
    if (!btn || !linksDiv) return;

    if (!btn.dataset._old) btn.dataset._old = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Generando Reporte…';
    linksDiv.innerHTML = '';

    netRun()
      .withSuccessHandler(res => {
        btn.disabled = false;
        btn.textContent = '📤 Reporte General';

        if (res?.ok && res?.html) {
          const ventana = window.open('', '_blank');
          if (ventana) {
            ventana.document.open();
            ventana.document.write(res.html);
            ventana.document.close();
          }

          if (res?.urlPDF) {
            linksDiv.innerHTML = getBtnPDF(res);
          }
          if (window.toast) toast("Reporte General generado con éxito 📊");
        } else {
          linksDiv.textContent = '❌ ' + (res?.error || 'No se pudo generar el reporte');
        }
      })
      .withFailureHandler(err => {
        btn.disabled = false;
        btn.textContent = btn.dataset._old;
        linksDiv.textContent = 'Error: ' + (err?.message || String(err));
      })
      .reporteGeneral(getAuthToken());
  });

  document.getElementById('btnDeudas')?.addEventListener('click', () => {
    const btn = document.getElementById('btnDeudas');
    const linksDiv = document.getElementById('deudasLinks');
    const $minInput = document.getElementById('deu-min');
    const valorMin = $minInput ? Number($minInput.value) : 15;
    
    if (!btn.dataset._old) btn.dataset._old = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Generando Lista...';
    linksDiv.innerHTML = "";
    
    netRun()
      .withSuccessHandler(res => {
        btn.disabled = false;
        btn.textContent = '✅ Lista Generada';
        if (res?.urlPDF) {
          linksDiv.innerHTML = getBtnPDF(res);
        } else {
          linksDiv.textContent = "❌ No se pudo generar el reporte";
        }
      })
      .withFailureHandler(err => {
        btn.disabled = false;
        btn.textContent = btn.dataset._old;
        linksDiv.textContent = "Error: " + (err.message || err);
      })
      .reporteDeudas(getAuthToken(), valorMin);
  });

  document.getElementById('btnRecExel')?.addEventListener('click', () => {
    const btn = document.getElementById('btnRecExel');
    const linksDiv = document.getElementById('exportLinks');
    if (!btn.dataset._old) btn.dataset._old = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Generando Recibos...';
    linksDiv.innerHTML = "";
    netRun()
      .withSuccessHandler(res => {
        btn.disabled = false;
        btn.textContent = '✅ Recibos Procesados';
        if (res?.urlDrive) {
          linksDiv.innerHTML = getBtnDrive(res) + getBtnExcel(res);
        } else {
          linksDiv.textContent = "❌ " + (res?.error || "No se pudo generar el archivo");
        }
      })
      .withFailureHandler(err => {
        btn.disabled = false;
        btn.textContent = btn.dataset._old;
        linksDiv.textContent = "Error: " + (err.message || err);
      })
      .obtenerRecibosXlsx(getAuthToken());
  });

  document.getElementById('btnRepAguas')?.addEventListener('click', () => {
    const btn = document.getElementById('btnRepAguas');
    const linksDiv = document.getElementById('aguasLinks');
    
    if (!btn.dataset._old) btn.dataset._old = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Generando Reportes...';
    linksDiv.innerHTML = '';

    const setError = (err) => {
      btn.disabled = false;
      btn.textContent = btn.dataset._old;
      linksDiv.textContent = 'Error: ' + (err?.message || err);
    };

    netRun()
      .withSuccessHandler((resXlsx) => {
        netRun()
          .withSuccessHandler((resPdf) => {
            btn.disabled = false;
            btn.textContent = '✅ Reportes Generados';

            if (resPdf?.ok && resPdf?.html) {
              const ventana = window.open('', '_blank');
              if (ventana) {
                ventana.document.open();
                ventana.document.write(resPdf.html);
                ventana.document.close();
              }
            }

            const parts = [];
            if (resXlsx?.urlDrive) parts.push(getBtnDrive(resXlsx));
            if (resXlsx?.urlDownload) parts.push(getBtnExcel(resXlsx));
            if (resPdf?.urlPDF) parts.push(getBtnPDF(resPdf));
            linksDiv.innerHTML = parts.join('');
          })
          .withFailureHandler(setError)
          .reporteAguasPDF(getAuthToken());
      })
      .withFailureHandler(setError)
      .obtenerContometrosXlsx(getAuthToken());
  });

  // 7. Listener Unificado de Mensajes
  window.addEventListener('message', (ev) => {
    const d = ev?.data;
    if (!d) return;

    if (d === 'contometros-close') closeContometrosForm?.();
    if (d === 'banco-form-close' || d === 'closeBancoForm') closeBancoForm?.();

    if (typeof d === 'object') {
      if (d.type === 'contometros-close') closeContometrosForm?.();
      if (d.type === 'banco-form-close' || d.type === 'closeBancoForm') closeBancoForm?.();
      if (d.type === 'closeContometros') closeContometrosForm?.();

      if (d.type === 'toast') toast?.(String(d.message || ''));

      if (d.type === 'contometros-auth-expired' || d.type === 'banco-auth-expired') {
        if (typeof cerrarSesion === 'function') {
          cerrarSesion();
        } else {
          if (typeof clearAuth === 'function') clearAuth();
          else {
            sessionStorage.removeItem('AUTH_TOKEN');
            sessionStorage.removeItem('AUTH_USER');
            sessionStorage.removeItem('AUTH_EXPIRE');
          }
          const loginScreen = document.getElementById("login-screen");
          if (loginScreen) loginScreen.style.display = "flex";
        }
      }
    }
  });

});
