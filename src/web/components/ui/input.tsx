import * as React from "react";
import { cn } from "@web/lib/utils";

const fieldControlBase =
  "w-full rounded-lg border border-input bg-background not-dark:bg-clip-padding text-foreground shadow-xs/5 outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/72 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24 disabled:cursor-not-allowed disabled:opacity-64 dark:bg-input/32 aria-invalid:border-destructive/64 aria-invalid:focus-visible:ring-destructive/20";

export type InputProps = Omit<React.ComponentProps<"input">, "size"> & {
  size?: "sm" | "default" | "lg";
};

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, size = "default", ...props },
  ref
) {
  return (
    <input
      ref={ref}
      data-slot="input"
      className={cn(
        fieldControlBase,
        size === "sm" && "h-7.5 px-2.5 text-xs sm:h-7",
        size === "default" && "h-8.5 px-3 text-sm sm:h-8",
        size === "lg" && "h-9.5 px-3 text-sm sm:h-9",
        className
      )}
      {...props}
    />
  );
});

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  function Textarea({ className, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        data-slot="textarea"
        className={cn(fieldControlBase, "min-h-16 px-3 py-2 text-sm leading-relaxed", className)}
        {...props}
      />
    );
  }
);

export type SelectProps = Omit<React.ComponentProps<"select">, "size"> & {
  size?: "sm" | "default" | "lg";
};

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, size = "default", ...props },
  ref
) {
  return (
    <select
      ref={ref}
      data-slot="select"
      className={cn(
        fieldControlBase,
        "cursor-pointer pr-7",
        size === "sm" && "h-7.5 px-2.5 text-xs sm:h-7",
        size === "default" && "h-8.5 px-3 text-sm sm:h-8",
        size === "lg" && "h-9.5 px-3 text-sm sm:h-9",
        className
      )}
      {...props}
    />
  );
});
