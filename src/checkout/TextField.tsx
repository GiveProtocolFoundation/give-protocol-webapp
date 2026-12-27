import React, { useId } from "react";

interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | null;
}

/**
 * Labelled text field with an error message
 * @param props - Label, error and attributes of the input
 * @returns Field
 */
export const TextField: React.FC<TextFieldProps> = ({
  label,
  error = null,
  ...attributes
}) => {
  const id = useId();
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1 block text-sm font-medium text-gray-700"
      >
        {label}
      </label>
      <input
        {...attributes}
        id={id}
        aria-invalid={error !== null}
        aria-describedby={error ? `${id}-error` : undefined}
        className="h-12 w-full rounded-md border border-gray-300 bg-white px-3 text-base text-gray-900 aria-[invalid=true]:border-red-600"
      />
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
};
