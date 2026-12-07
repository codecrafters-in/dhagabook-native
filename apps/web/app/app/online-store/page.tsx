"use client";
import { Btn, Card, Empty, Input, PageHead, Sel } from "../../components/ds";
import { TogRow } from "../../components/auth-misc";
import { useSession } from "../session";

export default function OnlineStore() {
  const s = useSession();
  return (
    <>
      <PageHead title="Online store" sub="Let customers see your catalog and order on their phone"><Btn kind="secondary" icon="search" disabled>Preview</Btn><Btn icon="share" disabled>Share store link</Btn></PageHead>
      <div className="mset">
        <div className="stack">
          <Card title="Store settings">
            <TogRow title="Store is live" sub="Customers can open your link" />
            <TogRow title="Show prices" sub="Hide prices to ask customers to enquire" />
            <TogRow title="Show stock" sub="Show Low stock or In stock tags" />
            <div className="fgrid" style={{ marginTop: 12 }}>
              <Input label="Store link" placeholder="Not created yet" disabled />
              <Sel label="Order notification" disabled><option>WhatsApp and app</option></Sel>
            </div>
            <p className="mnote" style={{ marginTop: 12 }}>The online store is not available yet.</p>
          </Card>
          <Card title="Published products" sub="Photos come from your product pages"><Empty>No products are on the store.</Empty></Card>
        </div>
        <Card title="Storefront preview"><Empty>{s.team.name} storefront will show here once the store is switched on.</Empty></Card>
      </div>
    </>
  );
}
