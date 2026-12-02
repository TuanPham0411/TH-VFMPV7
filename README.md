# TH-VFMPV7

Trang GPS hiển thị tốc độ, tọa độ, độ chính xác và hướng di chuyển từ điện thoại. Mở trang bằng HTTPS, bấm **Bật GPS** rồi cấp quyền **Vị trí**.

## Triển khai trên Raspberry Pi

Cần Docker Engine, Docker Compose và Tailscale trên Pi. Container Caddy phục vụ HTTP tại `100.65.166.80:8765`, địa chỉ Tailscale của Pi. Cloudflare Tunnel cung cấp HTTPS cho trình duyệt.

```sh
git clone https://github.com/TuanPham0411/TH-VFMPV7.git
cd TH-VFMPV7
docker compose up -d --build --wait
docker compose logs --tail=50 web
```

Trong Cloudflare Tunnel, sửa riêng route `mpv7.th.io.vn` để dùng service `http://100.65.166.80:8765`. Connector phải truy cập được IP và cổng này qua Tailscale. Nếu đã đặt tùy chọn **HTTP Host Header**, dùng `mpv7.th.io.vn`. Kiểm tra từ máy chạy connector:

```sh
curl -fsS -H 'Host: mpv7.th.io.vn' http://100.65.166.80:8765/ | grep -m1 '<title>'
curl -fsS https://mpv7.th.io.vn/ | grep -m1 '<title>'
```

Mở https://mpv7.th.io.vn trên điện thoại để thử GPS. Khi cập nhật thủ công, chạy `git pull --ff-only` rồi `docker compose up -d --build --wait`.

## Tự động cập nhật bằng GitHub Actions

Tạo runner riêng trên Pi từ **Settings → Actions → Runners → New self-hosted runner**. Chọn **Linux / ARM64** và làm theo lệnh tải xuống, kiểm tra checksum và đăng ký do GitHub cung cấp. Chạy phần đăng ký bằng một tài khoản Linux riêng như `mpv7-runner`, có quyền dùng Docker, và đặt tên runner cùng nhãn tùy chỉnh là `th-vfmpv7`. Giữ token đăng ký trong terminal của máy chủ. Quyền dùng nhóm `docker` trên máy tương đương quyền root. Chỉ cấp quyền chỉnh sửa workflow và cập nhật `main` cho người được phép triển khai lên Pi.

Sau khi đăng ký, chạy các lệnh sau từ thư mục runner bằng tài khoản quản trị:

```sh
sudo ./svc.sh install mpv7-runner
sudo ./svc.sh start
sudo ./svc.sh status
```

Khi runner hiện **Idle**, mở **Actions → Deploy to th-vfmpv7 → Run workflow**, chọn nhánh `main` và chạy lần đầu. Các lần push tiếp theo vào `main` sẽ tự cập nhật. Workflow dùng tên dự án Compose cố định `th-vfmpv7` để cập nhật đúng container. Kiểm tra lại `https://mpv7.th.io.vn/` sau khi workflow hoàn tất. Workflow chỉ triển khai từ `main` và chỉ chạy trên runner Linux ARM64 mang nhãn `th-vfmpv7`.
