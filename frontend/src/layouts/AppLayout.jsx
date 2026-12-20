import React from "react";
import Brand from "../components/Brand";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Outlet } from "react-router-dom";
import Sidebar from "../components/Sidebar";
export default function AppLayout() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <header>
        <Brand />
        <button
          aria-label="Toggle navigation"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
      </header>
      <Sidebar open={open} onClose={() => setOpen(false)} />
      <main>
        <Outlet />
      </main>
    </>
  );
}
