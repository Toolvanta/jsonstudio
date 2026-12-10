import type { ReactNode } from "react";

/**
 * Labelled input row for calculators: label above, control, optional unit on the right.
 * Pass any input/select as children, e.g.
 * <Field label="Loan amount" unit="PKR"><input type="number" /></Field>
 */
export function Field({
  label,
  unit,
  hint,
  children,
}: {
  label: string;
  unit?: ReactNode;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="tk-field">
      <span className="tk-field-label">{label}</span>
      <span className={unit ? "tk-field-control has-unit" : "tk-field-control"}>
        {children}
        {unit && <span className="tk-field-unit">{unit}</span>}
      </span>
      {hint && <span className="tk-field-hint">{hint}</span>}
    </label>
  );
}
