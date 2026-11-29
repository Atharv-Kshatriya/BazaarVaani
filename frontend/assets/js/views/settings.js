import { esc, icon, toast, awsRegionName } from "../ui.js";

export function renderSettings(root, ctx) {
  root.className = "view";
  const { state } = ctx;
  const p = state.profile;
  const live = state.api.mode === "live";
  const hook = `${location.origin}/webhook/whatsapp`;
  root.innerHTML = `<div class="page">
    <div class="pagehead"><div><h1>Settings</h1><p>Your business details print on every bill. WhatsApp connects your real business number.</p></div></div>
    <div class="grid grid--2" style="align-items:start">
      <form class="panel grid" data-profile>
        <h3>Business on the bill</h3>
        <label class="field"><span>Business name</span><input class="input" name="name" value="${esc(p.name || "")}" required></label>
        <div class="grid grid--2"><label class="field"><span>Owner</span><input class="input" name="owner" value="${esc(p.owner || "")}"></label>
        <label class="field"><span>GSTIN</span><input class="input" name="gstin" value="${esc(p.gstin || "")}" maxlength="15"></label></div>
        <label class="field"><span>Address</span><input class="input" name="address" value="${esc(p.address || "")}"></label>
        <div class="grid grid--3"><label class="field"><span>State code</span><input class="input" name="stateCode" value="${esc(p.stateCode || "")}" maxlength="2"></label>
        <label class="field"><span>Bill prefix</span><input class="input" name="invoicePrefix" value="${esc(p.invoicePrefix || "")}" maxlength="6"></label>
        <label class="field"><span>Credit days</span><input class="input num" name="creditDays" type="number" min="0" value="${esc(p.creditDays ?? 15)}"></label></div>
        <label class="field"><span>UPI ID for the Pay button on bills</span><input class="input" name="upi" value="${esc(p.upi || "")}" placeholder="yourbusiness@bank"><span class="hint">Leave empty to hide the Pay button.</span></label>
        <button class="btn btn--primary">Save details</button>
      </form>
      <div class="grid">
        <div class="panel grid">
          <h3>Autopilot</h3>
          <label class="switch"><input type="checkbox" data-autopilot ${p.autopilot ? "checked" : ""}> Send the bill automatically when every line is a confident match</label>
          <p class="small muted">Orders with any doubt, stock shortage or credit-limit issue always wait for you.</p>
        </div>
        <div class="panel grid">
          <h3>WhatsApp Business</h3>
          ${state.whatsapp?.enabled ? `<p><span class="chip chip--billed">${icon("check")}Connected</span> Messages to your WhatsApp number arrive in Orders.</p>` : `<p><span class="chip chip--review">Not connected</span> The retailer phone simulator works without it.</p>`}
          <ol class="steps-setup small">
            <li>On developers.facebook.com create an app, add WhatsApp, and note the phone number ID and token (Meta gives a free test number).</li>
            <li>Redeploy with <span class="code">WA_TOKEN=… WA_PHONE_ID=… bash deploy.sh</span></li>
            <li>In Meta → WhatsApp → Configuration set the webhook URL to <span class="code">${esc(hook)}</span> and the verify token to <span class="code">${esc(state.whatsapp?.verifyToken || "bazaarvaani-verify")}</span>, then subscribe to <b>messages</b>.</li>
            <li>Send a voice note to the number. It shows up here within seconds.</li>
          </ol>
        </div>
        <div class="panel grid">
          <h3>Running on</h3>
          <p class="small">${live ? `AWS, ${awsRegionName()}: API Gateway, Lambda, DynamoDB, S3, CloudFront, Amazon Bedrock (Nova for reading and photos, Voxtral for voice notes), Amazon Polly, EventBridge and SNS, all on the AWS Free plan.` : "Preview mode on this device. Deploy with deploy.sh to use Amazon Bedrock, Polly and the rest."}</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${state.profile.isDemo || !live ? `<button class="btn" data-reset>${icon("refresh")}Reset demo data</button>` : ""}
            <button class="btn btn--quiet" data-signout>Sign out</button>
          </div>
        </div>
      </div>
    </div>
  </div>`;
  root.querySelector("[data-profile]").onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await state.api.settings(Object.fromEntries(new FormData(e.target))); state.profile = r.profile; toast("Saved"); } catch (err) { toast(err.message, true); }
  };
  root.querySelector("[data-autopilot]").onchange = async (e) => {
    const r = await state.api.settings({ autopilot: e.target.checked }); state.profile = r.profile;
    toast(e.target.checked ? "Autopilot on" : "Autopilot off");
  };
  root.querySelector("[data-reset]")?.addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    await state.api.resetDemo();
    state.munim = [];
    await ctx.refreshMaster(); await ctx.refreshOrders();
    toast("Demo data reset");
    ctx.go("#/orders");
  });
  root.querySelector("[data-signout]").onclick = () => ctx.signOut();
}
