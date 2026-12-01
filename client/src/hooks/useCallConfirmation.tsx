import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

interface CallConfirmation {
  title: string;
  description: string;
}

export function useCallConfirmation(userId: string | undefined, canCall: boolean) {
  useUiLanguage();
  const [request, setRequest] = useState<CallConfirmation | null>(null);
  const resolvePending = useRef<((confirmed: boolean) => void) | null>(null);

  const finish = useCallback((confirmed: boolean) => {
    const resolve = resolvePending.current;
    resolvePending.current = null;
    setRequest(null);
    resolve?.(confirmed);
  }, []);

  useEffect(() => {
    finish(false);
    return () => {
      const resolve = resolvePending.current;
      resolvePending.current = null;
      resolve?.(false);
    };
  }, [userId, finish]);

  useEffect(() => {
    if (!canCall) finish(false);
  }, [canCall, finish]);

  const confirmCall = useCallback((details: CallConfirmation): Promise<boolean> => {
    if (!userId || !canCall || resolvePending.current) return Promise.resolve(false);
    return new Promise(resolve => {
      resolvePending.current = resolve;
      setRequest(details);
    });
  }, [userId, canCall]);

  const confirmationDialog = (
    <AlertDialog open={request !== null} onOpenChange={open => {
      if (!open) finish(false);
    }}>
      <AlertDialogContent data-testid="outgoing-call-confirmation">
        <AlertDialogHeader>
          <AlertDialogTitle>{request?.title}</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            {request?.description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => finish(false)}>{uiText("Cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={() => finish(true)} data-testid="confirm-start-call">
            {uiText("Start Call")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { confirmCall, confirmationDialog };
}
