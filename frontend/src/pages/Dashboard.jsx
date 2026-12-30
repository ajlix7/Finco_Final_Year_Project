import React from "react";
import {
  Clock,
  Flag,
  ArrowDownLeft,
  ArrowUpRight,
  ShieldCheck,
} from "lucide-react";
const metrics = [
  ["Pending approvals", "7", Clock],
  ["Flagged items", "4", Flag],
  ["Customers owe", "₦840,000", ArrowDownLeft],
  ["Supplier payables", "₦320,000", ArrowUpRight],
];
export default function Dashboard() {
  return (
    <>
      <div className="row">
        <h1>Dashboard</h1>
        <small>Sample data</small>
      </div>
      <div className="notice">
        <ShieldCheck />
        Audit trail verified · No changes found
      </div>
      <div className="metrics">
        {metrics.map(([label, value, Icon]) => (
          <section key={label}>
            <Icon />
            {label}
            <strong>{value}</strong>
          </section>
        ))}
      </div>
      <div className="panels">
        <section>
          <h2>Budget used by department</h2>
          {Object.entries({
            Sales: 92,
            Operations: 68,
            Admin: 42,
            Marketing: 35,
          }).map(([name, n]) => (
            <div key={name}>
              <div className="row">
                {name}
                <b>{n}%</b>
              </div>
              <progress value={n} max="100" aria-label={name} />
            </div>
          ))}
        </section>
        <section>
          <h2>Flagged transactions</h2>
          {[
            "Unusual transport cost",
            "Possible duplicate bill",
            "Missing receipt",
            "Split purchase",
          ].map((reason, i) => (
            <div className="item row" key={reason}>
              {reason}
              <b>#{1048 - i}</b>
            </div>
          ))}
        </section>
      </div>
      <section>
        <h2>Recent activity</h2>
        <div className="item row">
          Manager approved claim #1042<time>10:30</time>
        </div>
        <div className="item row">
          Accounts recorded bill #208<time>09:45</time>
        </div>
      </section>
    </>
  );
}
