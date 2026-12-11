// ==========================================
// GESTOS COMPARTILHADOS — leitores CBR e PDF
// Pinça com zoom focal, arrastar, deslizar e tocar nas bordas.
// ==========================================

export function createViewerGestures({
  viewport,
  getBase,          // () => ({ left, top }) canto superior esquerdo do conteúdo, sem transformação, relativo ao viewport
  apply,            // (zoom, translateX, translateY) => void
  isActive = () => true,
  onSwipe = null,   // (direction: 1 avançar | -1 voltar) => void
  onTap = null,     // (ratio 0..1 da largura do viewport) => void
  onGestureEnd = null,
  maxZoom = 3,
  preventDefault = false
}) {
  let zoom = 1;
  let translateX = 0;
  let translateY = 0;

  const pointers = new Map();

  let swipeStart = null;
  let panLast = null;
  let pinch = null;
  let isPinching = false;
  let pendingTapTimer = null;
  let pendingTap = null;

  const DOUBLE_TAP_DELAY = 280;
  const DOUBLE_TAP_DISTANCE = 48;
  const DOUBLE_TAP_ZOOM = 2.2;

  const clampZoom = value => Math.min(maxZoom, Math.max(1, value));

  function commit() {
    apply(zoom, translateX, translateY);
  }

  function reset() {
    zoom = 1;
    translateX = 0;
    translateY = 0;

    pointers.clear();
    swipeStart = null;
    panLast = null;
    pinch = null;
    isPinching = false;
    clearTimeout(pendingTapTimer);
    pendingTapTimer = null;
    pendingTap = null;

    commit();
  }

  function setZoom(value, focalPoint = null) {
    const nextZoom = clampZoom(value);

    if (nextZoom <= 1) {
      zoom = 1;
      translateX = 0;
      translateY = 0;
      commit();
      return;
    }

    const base = getBase();

    if (!base) {
      zoom = nextZoom;
      commit();
      return;
    }

    const anchor = focalPoint || {
      x: viewport.clientWidth / 2,
      y: viewport.clientHeight / 2
    };

    const imageX = (anchor.x - base.left - translateX) / zoom;
    const imageY = (anchor.y - base.top - translateY) / zoom;

    zoom = nextZoom;
    translateX = anchor.x - base.left - imageX * zoom;
    translateY = anchor.y - base.top - imageY * zoom;

    commit();
  }

  function twoPoints() {
    return Array.from(pointers.values()).slice(0, 2);
  }

  function beginPinch() {
    const [first, second] = twoPoints();
    const base = getBase();

    if (!first || !second || !base) return;

    const rect = viewport.getBoundingClientRect();
    const middleX = (first.x + second.x) / 2 - rect.left;
    const middleY = (first.y + second.y) / 2 - rect.top;

    const distance = Math.hypot(first.x - second.x, first.y - second.y);

    pinch = {
      distance,
      zoom,
      baseLeft: base.left,
      baseTop: base.top,
      anchorX: (middleX - base.left - translateX) / zoom,
      anchorY: (middleY - base.top - translateY) / zoom
    };

    isPinching = distance > 0;
    panLast = null;
  }

  function updatePinch() {
    if (!isPinching || !pinch || pinch.distance <= 0) return;

    const [first, second] = twoPoints();

    if (!first || !second) return;

    const rect = viewport.getBoundingClientRect();
    const middleX = (first.x + second.x) / 2 - rect.left;
    const middleY = (first.y + second.y) / 2 - rect.top;

    const distance = Math.hypot(first.x - second.x, first.y - second.y);

    zoom = clampZoom(pinch.zoom * (distance / pinch.distance));

    translateX = middleX - pinch.baseLeft - pinch.anchorX * zoom;
    translateY = middleY - pinch.baseTop - pinch.anchorY * zoom;

    if (zoom <= 1) {
      translateX = 0;
      translateY = 0;
    }

    commit();
  }

  function handleTap(point) {
    const now = Date.now();

    if (pendingTap) {
      const distance = Math.hypot(
        point.x - pendingTap.x,
        point.y - pendingTap.y
      );
      const elapsed = now - pendingTap.time;

      if (elapsed <= DOUBLE_TAP_DELAY && distance <= DOUBLE_TAP_DISTANCE) {
        clearTimeout(pendingTapTimer);
        pendingTapTimer = null;
        pendingTap = null;

        // Dois toques: amplia no ponto tocado; se já estiver ampliado, retorna.
        if (zoom > 1.05) {
          setZoom(1);
        } else {
          setZoom(DOUBLE_TAP_ZOOM, point);
        }
        return;
      }

      // Dois toques distantes são tratados como toques simples independentes.
      clearTimeout(pendingTapTimer);
      const previousTap = pendingTap;
      pendingTap = null;
      if (onTap) onTap(previousTap.x / Math.max(1, viewport.clientWidth));
    }

    pendingTap = { ...point, time: now };
    pendingTapTimer = setTimeout(() => {
      const tap = pendingTap;
      pendingTap = null;
      pendingTapTimer = null;
      if (tap && onTap) {
        onTap(tap.x / Math.max(1, viewport.clientWidth));
      }
    }, DOUBLE_TAP_DELAY);
  }

  function handleDown(event) {
    if (!isActive()) return;

    if (event.pointerType === "mouse" && event.button !== 0) return;

    if (preventDefault) event.preventDefault();

    try {
      viewport.setPointerCapture(event.pointerId);
    } catch (_) {}

    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size === 1) {
      swipeStart = { x: event.clientX, y: event.clientY, time: Date.now() };
      panLast = { x: event.clientX, y: event.clientY };
      isPinching = false;
    } else if (pointers.size === 2) {
      // Um segundo dedo iniciando pinça não deve disparar um toque simples pendente.
      clearTimeout(pendingTapTimer);
      pendingTapTimer = null;
      pendingTap = null;
      beginPinch();
    }
  }

  function handleMove(event) {
    if (!pointers.has(event.pointerId)) return;

    if (preventDefault) event.preventDefault();

    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size >= 2) {
      if (!isPinching) beginPinch();

      updatePinch();
      return;
    }

    if (!panLast) return;

    if (zoom > 1.05) {
      translateX += event.clientX - panLast.x;
      translateY += event.clientY - panLast.y;
      commit();
    }

    panLast = { x: event.clientX, y: event.clientY };
  }

  function handleUp(event) {
    if (!pointers.has(event.pointerId)) return;

    const start = swipeStart;
    const wasSingle = pointers.size === 1;
    const wasPinching = isPinching;

    pointers.delete(event.pointerId);

    // Decide a ação antes de limpar o estado; executa só no final.
    let action = null;

    if (
      wasSingle &&
      start &&
      !wasPinching &&
      event.type === "pointerup"
    ) {
      const deltaX = event.clientX - start.x;
      const deltaY = event.clientY - start.y;
      const elapsed = Date.now() - start.time;
      const movement = Math.hypot(deltaX, deltaY);
      const minimumSwipe = elapsed < 250 ? 35 : 55;

      // Toques rápidos continuam virando páginas mesmo com zoom ampliado.
      // Movimentos de arraste não são confundidos com toque.
      if (movement < 10 && elapsed < 350) {
        const rect = viewport.getBoundingClientRect();
        const point = {
          x: Math.max(0, Math.min(viewport.clientWidth, event.clientX - rect.left)),
          y: Math.max(0, Math.min(viewport.clientHeight, event.clientY - rect.top))
        };
        action = () => handleTap(point);
      } else if (
        zoom <= 1.05 &&
        Math.abs(deltaX) >= minimumSwipe &&
        Math.abs(deltaX) > Math.abs(deltaY) * 1.2
      ) {
        action = () => onSwipe && onSwipe(deltaX < 0 ? 1 : -1);
      }
    }

    if (pointers.size === 0) {
      swipeStart = null;
      panLast = null;
      isPinching = false;
      pinch = null;
    } else if (pointers.size === 1) {
      const remaining = Array.from(pointers.values())[0];

      swipeStart = null;
      panLast = { x: remaining.x, y: remaining.y };
      isPinching = false;
      pinch = null;
    }

    if (action) action();

    if (pointers.size === 0 && onGestureEnd) onGestureEnd();
  }

  viewport.addEventListener("pointerdown", handleDown);
  viewport.addEventListener("pointermove", handleMove);
  viewport.addEventListener("pointerup", handleUp);
  viewport.addEventListener("pointercancel", handleUp);

  return {
    reset,
    setZoom,
    getZoom: () => zoom,
    getTransform: () => ({ zoom, translateX, translateY })
  };
}
