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

## Tự động cập nhật bằng GitHub Actions

Tạo runner riêng trên Pi từ **Settings → Actions → Runners → New self-hosted runner**. Chọn **Linux / ARM64** và làm theo lệnh tải xuống, kiểm tra checksum và đăng ký do GitHub cung cấp. Chạy phần đăng ký bằng một tài khoản Linux riêng như `mpv7-runner`, có quyền dùng Docker, và đặt tên runner cùng nhãn tùy chỉnh là `th-vfmpv7`. Giữ token đăng ký trong terminal của máy chủ. Quyền dùng nhóm `docker` trên máy tương đương quyền root. Chỉ cấp quyền chỉnh sửa workflow và cập nhật `main` cho người được phép triển khai lên Pi.

Sau khi đăng ký, chạy các lệnh sau từ thư mục runner bằng tài khoản quản trị:

```sh
sudo ./svc.sh install mpv7-runner
sudo ./svc.sh start
sudo ./svc.sh status
```

Khi runner hiện **Idle**, mở **Actions → Deploy to th-vfmpv7 → Run workflow**, chọn nhánh `main` và chạy lần đầu. Các lần push tiếp theo vào `main` sẽ tự cập nhật. Workflow dùng tên dự án Compose cố định `th-vfmpv7` để cập nhật đúng container và giữ volume chứng chỉ. Kiểm tra lại `https://mpv7.th.io.vn/` sau khi workflow hoàn tất. Workflow chỉ triển khai từ `main` và chỉ chạy trên runner Linux ARM64 mang nhãn `th-vfmpv7`.
