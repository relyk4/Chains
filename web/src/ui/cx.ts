/** Joins the class names that apply; undefined for none, so the element gets no empty class. */
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ') || undefined;
