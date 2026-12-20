import React from "react";
import { Table } from "../components/UI";
export default function Tables() {
  return (
    <Table
      title="Recent claims"
      headers={["Reference", "Category", "Amount", "Status"]}
      rows={[
        ["CLM-0142", "Transport", "₦148,500", "Pending"],
        ["CLM-0141", "Meals", "₦8,000", "Approved"],
      ]}
    />
  );
}
