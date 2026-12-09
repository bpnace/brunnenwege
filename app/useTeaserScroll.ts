"use client";

import { useEffect, type RefObject } from "react";

/** Ease ordinary wheel travel from the cover to the map. Touch keeps native momentum. */
export function useTeaserScroll(map: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const region = map.current;
    if (!region) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let position = 0;
    let target = 0;
    let lastTime = 0;
    let lastWrittenY = 0;

    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    }

    function advance(now: number) {
      if (Math.abs(window.scrollY - lastWrittenY) > 1) {
        stop();
        return;
      }
      const elapsed = Math.max(0, now - lastTime);
      lastTime = now;
      position += (target - position) * (1 - Math.exp(-elapsed / 65));
      const finished = Math.abs(target - position) < 0.6;
      window.scrollTo({ top: finished ? target : position, behavior: "instant" });
      lastWrittenY = window.scrollY;
      frame = finished ? 0 : requestAnimationFrame(advance);
    }

    const onWheel = (event: WheelEvent) => {
      if (!event.cancelable || event.defaultPrevented || reduced.matches ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
          !event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
        stop();
        return;
      }
      const y = window.scrollY;
      // Finish a gesture that began at the cover, even if it crosses the toolbar.
      if (!frame && region.getBoundingClientRect().top < -1) return;
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? window.innerHeight : 1;
      const delta = event.deltaY * unit * 0.82;
      const reversing = (target - position) * delta < 0;
      if (!frame || reversing) {
        position = target = lastWrittenY = y;
        lastTime = performance.now();
      }
      const max = document.documentElement.scrollHeight - window.innerHeight;
      target = Math.max(0, Math.min(max, target + delta));
      event.preventDefault();
      if (!frame) frame = requestAnimationFrame(advance);
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("pointerdown", stop, { passive: true });
    window.addEventListener("keydown", stop);
    reduced.addEventListener("change", stop);
    return () => {
      stop();
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
      reduced.removeEventListener("change", stop);
    };
  }, [map]);
}
