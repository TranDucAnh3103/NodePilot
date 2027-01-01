import { LoginPage } from "mogh_ui";
import { useIsAuthenticated, useUserInvalidate } from "@/lib/hooks";

export default function Login(props: {
  passkeyIsPending?: boolean;
  totpIsPending?: boolean;
}) {
  const userInvalidate = useUserInvalidate();
  const alreadyLoggedIn = useIsAuthenticated();
  return (
    <LoginPage
      {...props}
      alreadyLoggedIn={alreadyLoggedIn}
      appName="NODEPILOT"
      iconLink="/nodepilot-512x512.png"
      iconLinkAlt="NodePilot"
      exampleConfigLink="https://github.com/TranDucAnh3103/NodePilot/blob/master/config/core.config.toml"
      onLogin={userInvalidate}
    />
  );
}
