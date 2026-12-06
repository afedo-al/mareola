import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { invoke } from "@tauri-apps/api/core";
import { useTauriEvent } from "../shared/useTauriEvent";
import { useSettings } from "../shared/useSettings";

/** Tarjeta calculada por el backend (src-tauri/src/previews.rs), en px lógicos. */
interface Card {
  hwnd: number;
  title: string;
  icon: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Tarjetas de previsualización. La miniatura en vivo la dibuja Windows encima
 * de cada tarjeta; aquí van el fondo, el icono de reserva, el título y cerrar.
 */
export function Preview() {
  useSettings(); // aplica tema y color de acento
  const [cards, setCards] = useState<Card[]>([]);
  useTauriEvent<Card[]>("preview-show", setCards);

  const activate = (hwnd: number) => {
    invoke("activate_window", { hwnd }).catch(() => {});
    invoke("hide_previews").catch(() => {});
  };
  const close = (hwnd: number) => {
    invoke("close_window", { hwnd }).catch(() => {});
    invoke("hide_previews").catch(() => {});
  };

  return (
    <AnimatePresence>
      {cards.map((c, i) => (
        <motion.div
          key={c.hwnd}
          className="card"
          style={{ left: c.x, top: c.y, width: c.w, height: c.h }}
          initial={{ opacity: 0, y: 10, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: "spring", stiffness: 500, damping: 34, delay: i * 0.03 }}
          onClick={() => activate(c.hwnd)}
        >
          <div className="thumb">{c.icon && <img className="thumb-fallback" src={c.icon} alt="" />}</div>
          <div className="caption">
            {c.icon && <img src={c.icon} alt="" />}
            <span>{c.title}</span>
            <button
              type="button"
              aria-label="Cerrar ventana"
              onClick={(e) => {
                e.stopPropagation();
                close(c.hwnd);
              }}
            >
              ×
            </button>
          </div>
        </motion.div>
      ))}
    </AnimatePresence>
  );
}
