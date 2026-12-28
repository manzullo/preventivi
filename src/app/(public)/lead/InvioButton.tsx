"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/design/ui";

/** Bottone che si spegne mentre la risposta parte: un doppio tocco non la manda due volte. */
export function InvioButton({ children, ...rest }: { children: React.ReactNode; arrow?: boolean; variant?: "primary" | "outline" }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} {...rest}>
      {pending ? "Un attimo..." : children}
    </Button>
  );
}
