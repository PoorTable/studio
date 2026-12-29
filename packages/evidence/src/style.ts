/** The look of Studio, without its web font: the pages load nothing. */
export const STYLE = `
*{box-sizing:border-box}
body{margin:0;background:#f4f4f1;color:#19191b;font:16px/1.5 "Instrument Sans","Helvetica Neue",Arial,sans-serif;overflow-wrap:anywhere}
a{color:#b23a10}a:hover{color:#7d2708}
:focus-visible{outline:3px solid #ff6a3d;outline-offset:2px}
header,main,footer{max-width:62rem;margin:0 auto;padding:20px clamp(12px,3vw,28px)}
header{padding-bottom:0}footer{color:#575752;font-size:14px}
main{display:flex;flex-direction:column;gap:18px}
h1{margin:6px 0;font-size:clamp(26px,5vw,34px);line-height:1.15;letter-spacing:-.02em}
h2{margin:0;font-size:22px;line-height:1.2;letter-spacing:-.015em}
h3{margin:0;font-size:17px;line-height:1.35}
h4{margin:14px 0 4px;font-size:15px;color:#575752}
p{margin:6px 0}ul{margin:6px 0;padding-left:20px}
.card,article,.verdict,.gaps{background:#fff;border-radius:20px;padding:clamp(16px,3vw,28px);box-shadow:0 8px 28px #19191b12}
.verdict{border-left:10px solid}
.verdict.passed{border-color:#2f6b34}.verdict.by-hand,.verdict.works-already{border-color:#575752}.verdict.failed{border-color:#b3260f}
.verdict.not-tested,.verdict.missing{border-color:#e2762b}
.gaps{background:#ffe8d9}.gaps.failed{background:#ffd9d0}.gaps.by-hand,.gaps.works-already{background:#fff}
.gaps li,article li{margin:6px 0}
.status{display:inline-block;padding:1px 10px;border:1px solid;border-radius:999px;font-size:14px;font-weight:600;white-space:nowrap}
.status.passed{background:#e3f1da;color:#1f5c2b}
.status.by-hand,.status.works-already{background:#f1f1ed;color:#19191b}
.status.failed{background:#ffd9d0;color:#8a1f0b}
.status.not-tested,.status.missing{background:#ffe8d9;color:#6b3a00}
.title{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 16px}
.quiet{color:#575752}
.words{font-size:18px}
.criterion{border-top:1px solid #e7e7e2;margin-top:18px;padding-top:14px}
.shots{display:flex;flex-wrap:wrap;align-items:flex-start;gap:18px;margin-top:12px}
figure{margin:0;min-width:0;flex:3 1 20rem}
figure.phone{flex:1 1 9rem;max-width:14rem}
img{display:block;max-width:100%;max-height:44rem;height:auto;border:1px solid #d9d9d3;border-radius:12px}
video{display:block;width:100%;max-height:30rem;margin-top:12px;border-radius:12px;background:#19191b}
figcaption{margin-top:6px;font-size:14px;color:#575752}
.problem{color:#8a1f0b;font-weight:600}
dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 18px;margin:12px 0}
dt{color:#575752}dd{margin:0}
table{width:100%;border-collapse:collapse;margin-top:10px}
th,td{text-align:left;vertical-align:top;padding:8px 10px 8px 0;border-top:1px solid #e7e7e2}
th{font-weight:500;width:60%;padding-right:18px}
code{font:14px/1.4 ui-monospace,Menlo,monospace}
@media (max-width:30rem){dl{grid-template-columns:minmax(0,1fr);gap:0}dd{margin-bottom:8px}figure.phone{max-width:none}figure.phone img{margin:0 auto}}
@page{margin:14mm}
@media print{
body{background:#fff;font-size:11pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}
header,main,footer{max-width:none;padding:0}
main{display:block}
main>*{margin-top:12px}
.card,article,.verdict,.gaps{box-shadow:none;border-radius:10px;padding:14px;border-top:1px solid #d9d9d3;border-right:1px solid #d9d9d3;border-bottom:1px solid #d9d9d3}
.card,article,.gaps{border-left:1px solid #d9d9d3}
h1,h2,h3,h4{break-after:avoid}
figure,.verdict,tr,li,dl{break-inside:avoid}
figure{flex-basis:0}figure.phone{max-width:11rem}
img{max-height:16cm}
video{display:none}
a{color:inherit}
}
`
