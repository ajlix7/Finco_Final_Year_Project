import React, { useState } from "react";
import { Camera } from "lucide-react";
import { Field } from "./Field";
export function Input({ label, ...props }) {
  return (
    <Field label={label}>
      <input {...props} />
    </Field>
  );
}
export function Select({ label, options, ...props }) {
  return (
    <Field label={label}>
      <select {...props}>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </Field>
  );
}
export function Textarea({ label, ...props }) {
  return (
    <Field label={label}>
      <textarea {...props} />
    </Field>
  );
}
export function FileUpload({ label, accept }) {
  const [file, setFile] = useState("");
  return (
    <label className="upload">
      <Camera />
      {file || label}
      <input
        type="file"
        aria-label={label}
        accept={accept}
        onChange={(e) => setFile(e.target.files[0]?.name || "")}
      />
    </label>
  );
}
