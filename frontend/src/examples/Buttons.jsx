import React, { useState } from "react";
import { Button } from "../components/UI";
export default function Buttons() {
  const [message, setMessage] = useState(
    "Choose an action to preview its effect.",
  );
  return (
    <div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Button onClick={() => setMessage("Approved in this example.")}>
          Approve
        </Button>
        <Button
          tone="light"
          onClick={() => setMessage("Draft saved in this example.")}
        >
          Save draft
        </Button>
        <Button
          tone="danger"
          onClick={() => setMessage("Rejected in this example.")}
        >
          Reject
        </Button>
        <Button disabled>Unavailable</Button>
      </div>
      <p role="status">{message}</p>
    </div>
  );
}
