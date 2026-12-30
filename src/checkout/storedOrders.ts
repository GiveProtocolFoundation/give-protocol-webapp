/**
 * Payments made in this browser, so that reloading /checkout/return can ask for
 * the outcome again. It holds no name, email or card.
 */
const STORAGE_KEY = "gp-checkout-orders";

/** What is needed to ask about a payment or to repeat it */
export interface StoredOrder {
  /** Our number for the payment */
  orderId: string;
  /** Helcim's id, once the payment window has told us */
  transactionId?: string;
  /** Proves that this browser started the payment */
  checkoutToken: string;
  /** ISO time after which this browser forgets the payment */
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
    // The outcome is still shown until the page is left.
  }
}

/**
 * Find an order started in this browser
 * @param orderId - Our number for the payment
 * @returns The order, or undefined
 */
export function findOrder(orderId: string): StoredOrder | undefined {
  return readOrders().find((order) => order.orderId === orderId);
}
