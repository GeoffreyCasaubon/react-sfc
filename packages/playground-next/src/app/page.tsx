import { randomUUID } from "node:crypto";
import ServerDataCard from "../components/ServerDataCard.rsfc";
import ClientPage from "./client-page";

// Force dynamic rendering: this page passes a timestamp as a prop,
// so static pre-generation at build time makes no sense.
export const dynamic = "force-dynamic";

// This is a React Server Component — it runs only on the server.
// ServerDataCard stays on the server; only the interactive counter hydrates.
export default function Page() {
  const serverTime = new Date().toISOString();
  const environment = process.env.NODE_ENV ?? "development";
  // Use the supplied build ID, or identify the current render.
  const buildId = process.env.NEXT_BUILD_ID ?? randomUUID().slice(0, 8);

  return (
    <>
      <ServerDataCard
        serverTime={serverTime}
        environment={environment}
        buildId={buildId}
      />
      <ClientPage />
    </>
  );
}
