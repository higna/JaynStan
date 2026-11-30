import baseToast from 'react-hot-toast';

type ToastHandler = typeof baseToast.success;
type ToastMessage = Parameters<ToastHandler>[0];
type ToastOptions = Parameters<ToastHandler>[1];

function hashMessage(message: unknown): string {
  const value = typeof message === 'string' ? message : typeof message === 'function' ? message.name || 'renderable' : String(message ?? '');
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
}

function deduped(handler: ToastHandler, kind: string): ToastHandler {
  return (message: ToastMessage, options?: ToastOptions) => handler(message, {
    ...options,
    id: options?.id ?? `jaynstan-${kind}-${hashMessage(message)}`,
  });
}

export const toast = Object.assign(
  (message: ToastMessage, options?: ToastOptions) => baseToast(message, {
    ...options,
    id: options?.id ?? `jaynstan-blank-${hashMessage(message)}`,
  }),
  {
    success: deduped(baseToast.success, 'success'),
    error: deduped(baseToast.error, 'error'),
    loading: deduped(baseToast.loading, 'loading'),
    custom: deduped(baseToast.custom, 'custom'),
    dismiss: baseToast.dismiss,
    dismissAll: baseToast.dismissAll,
    remove: baseToast.remove,
    removeAll: baseToast.removeAll,
    promise: baseToast.promise,
  },
);

export default toast;
