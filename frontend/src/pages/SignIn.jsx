import { Input, Button } from "../components/UI";
import React from "react";
import { Link } from "react-router-dom";
import Brand from "../components/Brand";
export default function SignIn() {
  return (
    <section className="auth">
      <Brand />
      <h1>Sign in</h1>
      <p>Preview only. Sign-in is coming soon.</p>
      <Input
        label="Email address"
        disabled
        type="email"
        placeholder="you@company.com"
      />
      <Input label="Password" disabled type="password" />
      <Button disabled>Sign in</Button>
      <Link to="/">Explore sample dashboard →</Link>
    </section>
  );
}
