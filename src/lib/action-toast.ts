import { toast as sonnerToast } from "sonner";

const ACTION_SUCCESS_EVENT = "lanhs:action-success";

export function showActionSuccess(message: string, title = "Action completed") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ACTION_SUCCESS_EVENT, { detail: { title, message } }));
}

export function subscribeToActionSuccess(listener: (detail: { title: string; message: string }) => void) {
  const handle = (event: Event) => {
    const detail = (event as CustomEvent<{ title: string; message: string }>).detail;
    listener(detail);
  };
  window.addEventListener(ACTION_SUCCESS_EVENT, handle);
  return () => window.removeEventListener(ACTION_SUCCESS_EVENT, handle);
}

export const actionToast = {
  success: showActionSuccess,
  error: (message: string) => sonnerToast.error(message),
  message: (message: string) => sonnerToast(message),
};
