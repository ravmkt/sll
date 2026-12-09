import { toast } from "sonner";
import { openAlertModal } from "@/components/common/AppModal";

export const showSuccess = (message: string) => {
  toast.success(message);
};

export const showError = (message: string) => {
  openAlertModal({ title: "ATENÇÃO", message, confirmLabel: "Entendi" });
};

export const showWarning = (message: string) => {
  openAlertModal({ title: "AVISO", message, confirmLabel: "Entendi" });
};

export const showInfo = (message: string) => {
  toast.info(message);
};

export const showLoading = (message: string) => {
  return toast.loading(message);
};

export const dismissToast = (toastId: string) => {
  toast.dismiss(toastId);
};