"use client";
import type { ComponentProps, PointerEvent } from "react";

/** Tells the stylesheet where the pointer is, from -1 to 1. No React update, so it stays smooth. */
const follow = (e: PointerEvent<HTMLElement>) => {
  if (e.pointerType !== "mouse") return;
  const el = e.currentTarget;
  const box = el.getBoundingClientRect();
  el.style.setProperty("--tx", (((e.clientX - box.left) / box.width) * 2 - 1).toFixed(3));
  el.style.setProperty("--ty", (((e.clientY - box.top) / box.height) * 2 - 1).toFixed(3));
};
const settle = (e: PointerEvent<HTMLElement>) => {
  e.currentTarget.style.setProperty("--tx", "0");
  e.currentTarget.style.setProperty("--ty", "0");
};
export const Tilt = (props: ComponentProps<"div">) => <div onPointerMove={follow} onPointerLeave={settle} {...props} />;
