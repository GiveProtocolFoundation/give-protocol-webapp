const TIMEOUT_MS = 15_000;

/** A script from another site */
export interface ExternalScript<Global> {
  src: string;
  /** Hash of the file, for scripts with a fixed version */
  integrity?: string;
  /** Read the global object that the script puts on the page */
  read: () => Global | undefined;
}

const loads = new Map<string, Promise<void>>();

/**
 * Add a script to the page
 * @param src - Address of the script
 * @param integrity - Hash of the file, if its version is fixed
 * @returns Resolves when the script has run
 */
function addScript(src: string, integrity?: string): Promise<void> {
  /** Add the script and wait for it */
  const load = (resolve: () => void, reject: (error: Error) => void): void => {
    const element = document.createElement("script");
    /** Treat a script that takes too long as failed */
    const giveUp = (): void => {
      element.dispatchEvent(new Event("error"));
    };
    const timer = setTimeout(giveUp, TIMEOUT_MS);
    /** Remove the script so that the next attempt starts clean */
    const fail = (): void => {
      clearTimeout(timer);
      element.remove();
      reject(new Error(`${src} could not be loaded`));
    };
    /** Report that the script has run */
    const finish = (): void => {
      clearTimeout(timer);
      resolve();
    };
    element.src = src;
    element.async = true;
    if (integrity) {
      element.integrity = integrity;
      element.crossOrigin = "anonymous";
    }
    element.onload = finish;
    element.onerror = fail;
    document.head.appendChild(element);
  };
  return new Promise(load);
}

/**
 * Load a script once per page; a failed load may be tried again
 * @param script - The script
 * @returns Its global object
 */
export async function loadScript<Global>({
  src,
  integrity,
  read,
}: ExternalScript<Global>): Promise<Global> {
  const load = loads.get(src) ?? addScript(src, integrity);
  loads.set(src, load);
  try {
    await load;
    const value = read();
    if (!value) throw new Error(`${src} did not start`);
    return value;
  } catch (error) {
    loads.delete(src);
    throw error;
  }
}
