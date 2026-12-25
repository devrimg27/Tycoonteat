import { productName } from '../src/game/store';
import type { Panel } from './api';
import { Problem, Stat, usePanel, useView } from './parts';
import { date, money, number } from './text';

const load = (panel: Panel) => panel.sales();

export function SalesPage() {
  const { openPlayer } = usePanel();
  const { data, error } = useView(load);
  if (data === null) return error === null ? <p>Yükleniyor…</p> : <Problem code={error} />;
  return (
    <>
      <h2>Satışlar</h2>
      <Problem code={error} />
      <section className="stats">
        <Stat label="Son 30 gün" value={money(data.month)} note="liste fiyatıyla" />
        <Stat label="Toplam" value={money(data.total)} note="liste fiyatıyla" />
        <Stat label="Bugünkü satış" value={`${number(data.salesToday)} adet`} />
        <Stat
          label="Bugün izlenen reklam"
          value={number(data.ads.today)}
          note={`30 günde ${number(data.ads.month)}, toplam ${number(data.ads.all)}`}
        />
      </section>
      <p className="hint">
        Google&apos;ın payı, vergi ve iadeler düşülmemiştir. Kesin kazancın Play Console&apos;da,
        reklam kazancın AdMob&apos;da yazar.
      </p>
      {data.products.length === 0 ? (
        <p>Henüz satış yok.</p>
      ) : (
        <div className="columns">
          <div>
            <h3>Ürünlere göre</h3>
            <div className="table">
              <table>
                <thead>
                  <tr>
                    <th>Ürün</th>
                    <th className="num">30 gün</th>
                    <th className="num">Toplam</th>
                    <th className="num">Tutar</th>
                  </tr>
                </thead>
                <tbody>
                  {data.products.map((p) => (
                    <tr key={p.productId}>
                      <td>{productName(p.productId)}</td>
                      <td className="num">{number(p.month)}</td>
                      <td className="num">{number(p.all)}</td>
                      <td className="num">{money(p.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <h3>Son satışlar</h3>
            <div className="table">
              <table>
                <thead>
                  <tr>
                    <th>Tarih</th>
                    <th>Oyuncu</th>
                    <th>Ürün</th>
                    <th className="num">Fiyat</th>
                  </tr>
                </thead>
                <tbody>
                  {data.last.map((p) => (
                    <tr key={p.orderId}>
                      <td className="nowrap">{date(p.atMs)}</td>
                      <td>
                        <button
                          type="button"
                          className="link"
                          onClick={() => openPlayer(p.accountId)}
                        >
                          {p.companyName}
                        </button>
                      </td>
                      <td>{productName(p.productId)}</td>
                      <td className="num">{money(p.price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
