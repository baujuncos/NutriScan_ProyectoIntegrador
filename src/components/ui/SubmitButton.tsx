'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import Spinner from './Spinner';

interface SubmitButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /** Qué mostrar mientras el formulario se envía. Sin esto se muestra la ruedita antes del texto. */
  pendingChildren?: ReactNode;
  /** Tamaño de la ruedita (px). */
  spinnerSize?: number;
}

/**
 * Botón de envío para formularios con server action: mientras la acción corre queda deshabilitado
 * y muestra una ruedita. Evita el reclic (y la carga duplicada) cuando la respuesta tarda.
 * Tiene que estar DENTRO del <form>: `useFormStatus` lee el estado del formulario padre.
 */
export default function SubmitButton({ children, pendingChildren, spinnerSize = 16, disabled, className = '', ...props }: SubmitButtonProps) {
  const { pending } = useFormStatus();
  return (
    <button
      {...props}
      type="submit"
      disabled={disabled || pending}
      aria-busy={pending}
      className={`${className} ${pending ? 'cursor-progress' : ''}`}
    >
      {pending ? (
        pendingChildren ?? (
          <span className="inline-flex items-center justify-center gap-2">
            <Spinner size={spinnerSize} />
            {children}
          </span>
        )
      ) : (
        children
      )}
    </button>
  );
}
