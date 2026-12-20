import React, { useState } from "react";
import { Input, Select, Textarea, FileUpload, Button } from "../components/UI";
export default function Forms() {
  const [result, setResult] = useState("");
  function preview(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setResult(
      fields.get("category") +
        " · ₦" +
        fields.get("amount") +
        " · Preview only",
    );
  }
  return (
    <form onSubmit={preview} onChange={() => setResult("")}>
      <Select
        label="Category"
        name="category"
        options={["Transport", "Meals", "Supplies"]}
      />
      <Input
        label="Amount (₦)"
        name="amount"
        type="number"
        min="0.01"
        step="0.01"
        required
        placeholder="0.00"
      />
      <Textarea
        label="Purpose (optional)"
        name="purpose"
        placeholder="What was this for?"
      />
      <FileUpload
        label="Choose a sample receipt"
        accept="image/*,application/pdf"
      />
      <Button type="submit">Preview claim</Button>
      <p role="status">{result}</p>
    </form>
  );
}
