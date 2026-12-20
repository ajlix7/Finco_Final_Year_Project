import Feedback from "../components/Feedback";
import { metrics, budget, flags, activity } from "../sample";
import React, { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { Button, Table } from "../components/UI";
export default function Dashboard() {
  const [period, setPeriod] = useState("This month");
  const [info, setInfo] = useState(false);
  return (
    <>
      <div className="row">
        <h1>Dashboard</h1>
        <select
          aria-label="Date range"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
        >
          <option>This month</option>
          <option>Last month</option>
        </select>
      </div>
      <div className="notice">
        <ShieldCheck />
        <div>
          <b>Audit trail verified · No changes found</b>
          <br />
          Last anchor 08 Nov, 23:59 · 3f9a…c21e
        </div>
        <Button tone="light" onClick={() => setInfo(!info)}>
          Verify now
        </Button>
      </div>
      {info && (
        <p role="status">
          Preview only. Live verification requires the audit service.
        </p>
      )}
      {period === "Last month" ? (
        <Feedback state="empty">No sample records for last month.</Feedback>
      ) : (
        <>
          <div className="metrics">
            {metrics.map(([label, value, hint]) => (
              <section key={label}>
                {label}
                <strong>{value}</strong>
                {hint}
              </section>
            ))}
          </div>
          <div className="panels">
            <section>
              <h2>Budget used by department</h2>
              {Object.entries(budget).map(([k, v]) => (
                <div className="bar" key={k}>
                  {k}
                  <progress aria-label={k} value={v} max="100" />
                  <b>{v}%</b>
                </div>
              ))}
              <p>Sales is spending faster than usual this month.</p>
            </section>
            <Table
              title="Flagged items needing attention"
              headers={["Ref", "Type", "Amount", "Main reason"]}
              rows={flags.map(([ref, ...rest]) => [
                ref === "CLM-0142" ? <Link to="/approvals">{ref}</Link> : ref,
                ...rest,
              ])}
            />
          </div>
          <Table
            title="Recent activity"
            headers={["Time", "User", "Action", "Record"]}
            rows={activity}
          />
        </>
      )}
    </>
  );
}
