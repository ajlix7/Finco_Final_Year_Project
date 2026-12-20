function validateDate(target) {
  const [d, m, y] = target.value.split("/").map(Number);
  const date = new Date(y, m - 1, d);
  target.setCustomValidity(
    /^[0-9]{2}[/][0-9]{2}[/][0-9]{4}$/.test(target.value) &&
      date.getDate() === d &&
      date.getMonth() === m - 1 &&
      date.getFullYear() === y
      ? ""
      : "Enter a valid date in DD/MM/YYYY format",
  );
}
import React, { useState } from "react";
import { Link } from "react-router-dom";

import { Button, Input, Select, Textarea, FileUpload } from "../components/UI";
export default function Claims() {
  const [kind, setKind] = useState("Reimbursement"),
    [msg, setMsg] = useState(""),
    [draft, setDraft] = useState(null);
  function save(form) {
    setDraft({ ...Object.fromEntries(new FormData(form)), kind });
    setMsg(
      "Draft kept until you leave this screen. Attachments are not saved.",
    );
  }
  return (
    <div className="claim">
      <h1>New expense claim</h1>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setMsg("Preview complete. Nothing was sent to your manager.");
        }}
        onChange={() => setMsg("")}
      >
        <section>
          <h2 id="kind">Claim type</h2>
          <div className="pair" role="group" aria-labelledby="kind">
            {["Reimbursement", "Retire cash advance"].map((k) => (
              <Button
                key={k}
                aria-pressed={kind === k}
                tone={kind === k ? "" : "light"}
                onClick={() => {
                  setKind(k);
                  setMsg("");
                }}
              >
                {k}
              </Button>
            ))}
          </div>
          <Select
            label="Category"
            name="category"
            options={["Transport", "Meals", "Supplies", "Other"]}
          />
          <div className="pair">
            <Input
              label="Amount (₦)"
              required
              type="number"
              min="0.01"
              step="0.01"
              placeholder="0.00"
              name="amount"
            />
            <Input
              label="Expense date"
              required
              name="date"
              placeholder="DD/MM/YYYY"
              maxLength={10}
              onChange={(e) => validateDate(e.target)}
            />
          </div>
          <Input
            label="Vendor or paid to"
            required
            name="vendor"
            pattern=".*\S.*"
            placeholder="e.g. Transport company"
          />
          <Textarea
            label="Purpose"
            required
            name="purpose"
            onChange={(e) =>
              e.target.setCustomValidity(
                e.target.value.trim() ? "" : "Enter a purpose",
              )
            }
            placeholder="Why was this spent?"
          />
          <b>Receipt</b>
          <FileUpload
            label="Take a photo or upload a receipt"
            accept="image/*,application/pdf"
          />
          <p>Receipts are required above your company’s limit.</p>
          <div className="notice">Sample budget left this month · ₦220,000</div>
          <div className="actions">
            <Button tone="light" onClick={(e) => save(e.currentTarget.form)}>
              Save draft
            </Button>
            <Button type="submit">Submit claim</Button>
          </div>
          <p role="status">{msg}</p>
        </section>
        <Button
          hidden={!draft}
          tone="light"
          onClick={(e) => {
            for (const [k, v] of Object.entries(draft))
              if (k !== "kind")
                e.currentTarget.form.elements.namedItem(k).value = v;
            const controls = e.currentTarget.form.elements;
            validateDate(controls.date);
            controls.purpose.setCustomValidity(
              controls.purpose.value.trim() ? "" : "Enter a purpose",
            );
            controls.date.focus();
            setKind(draft.kind);
            setMsg("Draft restored. Check the receipt before submitting.");
          }}
        >
          Restore draft
        </Button>
        <p>
          Submitted claims are checked automatically and sent to your line
          manager. This preview does not send claims.
        </p>
        <footer>
          <Link to="/">Home</Link>
          <b aria-current="page">New claim</b>
          <Link to="/my-claims">My claims</Link>
          <Link to="/alerts">Alerts</Link>
        </footer>
      </form>
    </div>
  );
}
