"use client";

import { useEffect } from "react";
import { translate } from "@/lib/i18n";

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE", "NOSCRIPT", "SVG"]);
const ATTRS = ["placeholder", "title", "aria-label"] as const;
const kn = (s: string) => translate("kn", s);

/**
 * Kannada mode: translates every visible interface text in the page, including text that appears later
 * (results after saving, live totals, client navigation). Typed values, form inputs and anything inside
 * [data-no-translate] (printed GST documents) are left untouched.
 */
export function KannadaDom() {
  useEffect(() => {
    const written = new WeakMap<Node, string>();
    const attrDone = new WeakMap<Element, Record<string, string>>();
    const skipped = (el: Element | null) => {
      for (let e = el; e; e = e.parentElement) {
        if (SKIP_TAGS.has(e.tagName.toUpperCase()) || e.hasAttribute("data-no-translate") || (e as HTMLElement).isContentEditable) return true;
      }
      return false;
    };
    const doText = (n: Text) => {
      const v = n.nodeValue ?? "";
      if (written.get(n) === v || !/[A-Za-z]/.test(v) || skipped(n.parentElement)) return;
      const out = kn(v);
      written.set(n, out);
      if (out !== v) n.nodeValue = out;
    };
    const doEl = (el: Element) => {
      const seen = attrDone.get(el) ?? {};
      let skip: boolean | null = null;
      for (const a of ATTRS) {
        const v = el.getAttribute(a);
        if (!v || seen[a] === v || !/[A-Za-z]/.test(v)) continue;
        skip ??= skipped(el);
        if (skip) return;
        const out = kn(v);
        seen[a] = out;
        if (out !== v) el.setAttribute(a, out);
      }
      attrDone.set(el, seen);
    };
    const walk = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) return doText(root as Text);
      if (root.nodeType !== Node.ELEMENT_NODE) return;
      doEl(root as Element);
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
        else doEl(n as Element);
      }
    };
    const fixTitle = () => {
      const [page, ...rest] = document.title.split(" · ");
      const t = [kn(page), ...rest].join(" · ");
      if (t !== document.title) document.title = t;
    };

    walk(document.body);
    fixTitle();
    document.documentElement.classList.add("kn-ready");

    const pending = new Set<Node>();
    let raf = 0;
    const flush = () => {
      raf = 0;
      for (const n of pending) if (n.isConnected) walk(n);
      pending.clear();
      fixTitle();
    };
    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "childList") m.addedNodes.forEach((n) => pending.add(n));
        else pending.add(m.target);
      }
      if (!raf) raf = requestAnimationFrame(flush);
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
    const titleObs = new MutationObserver(() => fixTitle());
    const head = document.querySelector("head");
    if (head) titleObs.observe(head, { subtree: true, childList: true, characterData: true });
    return () => {
      obs.disconnect();
      titleObs.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}
