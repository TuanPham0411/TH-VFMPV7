# TH-VFMPV7

Trang GPS hiển thị tốc độ, tọa độ, độ chính xác và hướng di chuyển từ điện thoại. Mở trang bằng HTTPS, bấm **Bật GPS** rồi cấp quyền **Vị trí**.

## Triển khai trên Raspberry Pi

Cần Docker Engine và Docker Compose. Trỏ bản ghi DNS A của `mpv7.th.io.vn` đến IPv4 công khai có thể tới máy chủ. Nếu Pi nằm sau router, chuyển tiếp TCP 80 và 443 về IP LAN của Pi. Chỉ tạo bản ghi AAAA khi máy chủ có IPv6 công khai và hai cổng đó truy cập được qua IPv6. Caddy dùng các cổng này để nhận lưu lượng và tự cấp HTTPS.

```sh
git clone https://github.com/TuanPham0411/TH-VFMPV7.git
cd TH-VFMPV7
docker compose up -d --build
docker compose logs --tail=50 web
curl --fail --show-error --silent https://mpv7.th.io.vn/ -o /dev/null
```

Mở https://mpv7.th.io.vn trên điện thoại để thử GPS. Khi cập nhật, chạy `git pull --ff-only` rồi `docker compose up -d --build`. Volume `caddy_data` lưu chứng chỉ HTTPS giữa các lần cập nhật.
