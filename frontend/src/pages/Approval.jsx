import { Link } from "react-router-dom";
import { details, historyRows, reasons } from "../sample";
import React, { useState } from "react";
import { Button, Textarea, Details, FlagReasons } from "../components/UI";
function Receipt() {
  return (
    <div className="paper">
      <b>Vendor B Logistics</b>
      <p>12 Sep · Transport</p>Client delivery trip
      <hr />
      ₦148,500<p>Sample receipt</p>
    </div>
  );
}
export default function Approval() {
  const [msg, setMsg] = useState(""),
    [zoom, setZoom] = useState(false);
  return (
    <>
      <div className="row">
        <div className="trail">
          <h1>Claim CLM-0142</h1>
          <div aria-label="Breadcrumb" role="navigation">
            <Link to="/approval-queue">Approvals</Link> &rsaquo;{" "}
            <Link to="/pending">Pending</Link> &rsaquo; CLM-0142
          </div>
        </div>
        <small>Step 2 of 3 · General manager</small>
      </div>
      <div className="panels">
        <div className="stack">
          <FlagReasons reasons={reasons} />
          <Details title="Claim details" rows={details} />
        </div>
        <div className="stack">
          <button
            className="receipt"
            aria-expanded={zoom}
            onClick={() => setZoom(!zoom)}
          >
            <Receipt />
            {zoom ? "Reduce receipt" : "Enlarge receipt"}
          </button>
          <section>
            <b>Sales · Transport budget this month</b>
            <progress aria-label="Transport budget used" value="78" max="100" />
            ₦780,000 of ₦1,000,000 · ₦220,000 left
          </section>
          <Details title="Approval history" rows={historyRows} />
        </div>
      </div>
      <section>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setMsg(
              (e.nativeEvent.submitter?.innerText ?? "Decision") +
                " · Preview only. No decision recorded.",
            );
          }}
        >
          <Textarea
            label="Comment or reason (required to approve)"
            required
            onChange={({ target }) => {
              target.setCustomValidity(
                target.value.trim() ? "" : "Enter a reason",
              );
              setMsg("");
            }}
          />

          <div className="actions">
            <Button type="submit" formNoValidate tone="light">
              Ask for more information
            </Button>
            <Button type="submit" formNoValidate tone="danger">
              Reject
            </Button>
            <Button type="submit">Override flag and approve</Button>
          </div>
          <p role="status">
            {msg || "Sample claim · Decisions are disabled in this preview."}
          </p>
          <p>
            In the live system, every decision and reason is written to the
            tamper-evident audit trail.
          </p>
        </form>
      </section>
    </>
  );
}
