"use client";

import { useEffect, useState } from "react";

export type CartItem =
  | { type: "custom"; key: string; label: string; productTypeId: string; materialId: string; width: number; height: number; sides: number; qty: number; price: number }
  | { type: "ready"; key: string; label: string; readyStockId: number; price: number };

const KEY = "cart-v1";

export function readCart(): CartItem[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function writeCart(items: CartItem[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  window.dispatchEvent(new Event("cart-change"));
}

export function addToCart(item: CartItem) {
  const items = readCart().filter((i) => i.key !== item.key);
  writeCart([...items, item]);
}

export function useCart() {
  const [items, setItems] = useState<CartItem[]>([]);
  useEffect(() => {
    const sync = () => setItems(readCart());
    sync();
    window.addEventListener("cart-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("cart-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return items;
}

export function CartCount() {
  const items = useCart();
  return <span>Cart ({items.length})</span>;
}
