/**
 * Orders started in this browser. A donor who pays on PayPal's own page comes
 * back to /checkout/return, sometimes in a new tab; this is how that page finds
 * the token it needs to finish the payment. It holds no name, email or card.
 */
const STORAGE_KEY = "gp-checkout-orders";

/** What is needed to finish or repeat a payment */
export interface StoredOrder {
  orderId: string;
  /** Proves that this browser created the order */
  checkoutToken: string;
  /** ISO time after which the server refuses the order */
  expiresAt: string;
  charityName: string;
  /** Address of the form with this gift filled in */
  formUrl: string;
}

/** Copy for browsers that block storage; lasts until the page is left */
let memory: StoredOrder[] = [];

/**
 * Read the orders that can still be finished
 * @returns Orders
 */
function readOrders(): StoredOrder[] {
  let orders = memory;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) orders = JSON.parse(stored) as StoredOrder[];
  } catch {
    // Blocked or damaged storage: use the copy in memory.
  }
  const now = Date.now();
  return orders.filter((order) => new Date(order.expiresAt).getTime() > now);
}

/**
 * Remember an order
 * @param order - The order
 */
export function storeOrder(order: StoredOrder): void {
  memory = [...readOrders(), order];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // Payments that stay on this page still work.
  }
}

/**
 * Find an order started in this browser
 * @param orderId - PayPal order id
 * @returns The order, or undefined
 */
export function findOrder(orderId: string): StoredOrder | undefined {
  return readOrders().find((order) => order.orderId === orderId);
}
