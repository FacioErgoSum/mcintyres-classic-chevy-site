/** The short order number customers see (the end of the Stripe checkout id). Also our PO number to Golden Star. */
export function orderNumber(id: string) {
  return id.slice(-10).toUpperCase();
}
