import { describe, expect, it } from "vitest";
import { clientIpFrom } from "@/lib/client-ip";

describe("istemci IP'si", () => {
  it("tek vekilde sağdaki değer alınır; istemcinin eklediği sahte değerler yok sayılır", () => {
    expect(clientIpFrom("203.0.113.9", 1)).toBe("203.0.113.9");
    // saldırgan başa sahte adres ekler; vekil gerçek adresi sona yazar
    expect(clientIpFrom("1.2.3.4, 198.51.100.7", 1)).toBe("198.51.100.7");
    expect(clientIpFrom("9.9.9.9, 8.8.8.8, 198.51.100.7", 1)).toBe("198.51.100.7");
  });
  it("iki vekilde sağdan ikinci değer alınır", () => {
    expect(clientIpFrom("1.2.3.4, 198.51.100.7, 10.0.0.2", 2)).toBe("198.51.100.7");
  });
  it("vekil yoksa başlığa güvenilmez", () => {
    expect(clientIpFrom("1.2.3.4", 0)).toBe("unknown");
    expect(clientIpFrom("1.2.3.4", 0, "203.0.113.5")).toBe("203.0.113.5");
  });
  it("başlık eksik ya da beklenenden kısaysa yedek değere düşer", () => {
    expect(clientIpFrom(null, 1)).toBe("unknown");
    expect(clientIpFrom("", 1, "::1")).toBe("::1");
    expect(clientIpFrom("198.51.100.7", 2, "::1")).toBe("::1");
  });
  it("IP'ye benzemeyen değer kabul edilmez", () => {
    expect(clientIpFrom("<script>alert(1)</script>", 1)).toBe("unknown");
    expect(clientIpFrom("login:5:evil\nkey", 1)).toBe("unknown");
    expect(clientIpFrom("a".repeat(200), 1)).toBe("unknown");
    expect(clientIpFrom("2001:db8::1", 1)).toBe("2001:db8::1");
  });
});
