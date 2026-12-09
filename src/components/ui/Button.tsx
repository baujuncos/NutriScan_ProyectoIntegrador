'use client';

import { ButtonHTMLAttributes, forwardRef } from 'react';
import Spinner from './Spinner';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', loading, children, disabled, className = '', ...props }, ref) => {
    const base =
      'inline-flex items-center justify-center font-medium rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed';

    const variants = {
      primary: 'btn-brand bg-[#005ba4] text-white focus-visible:ring-blue-500',
      secondary: 'btn-brand bg-[#005ba4] text-white focus-visible:ring-blue-500',
      outline: 'border border-blue-700 text-blue-700 hover:bg-blue-50 focus-visible:ring-blue-500',
      ghost: 'text-gray-600 hover:bg-gray-100 focus-visible:ring-gray-400',
    };


    const sizes = {
      sm: 'min-h-9 px-3 py-1.5 text-sm',
      md: 'min-h-11 px-4 py-2 text-sm',
      lg: 'min-h-12 px-6 py-3 text-base',
    };

    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
        {...props}
      >
        {loading && <Spinner className="-ml-1 mr-2" />}
        {children}
      </button>
    );
  },
);

Button.displayName = 'Button';
export default Button;
