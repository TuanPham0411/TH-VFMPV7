# TH-VFMPV7

Trang GPS hiển thị tốc độ, tọa độ, độ chính xác và hướng di chuyển từ thiết bị đang mở trang. Mở trang bằng HTTPS, bấm **Bật GPS** rồi cấp quyền **Vị trí**.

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

## Đăng nhập Google và playlist

Tạo OAuth Client ID loại **Web application** trong Google Cloud và thêm
`https://mpv7.th.io.vn` vào **Authorized JavaScript origins**. Cấu hình màn hình
đồng ý OAuth và thêm người dùng thử nếu ứng dụng đang ở chế độ Testing.

Với GitHub Actions, đặt Client ID vào biến repository `GOOGLE_CLIENT_ID` tại
**Settings → Secrets and variables → Actions → Variables**. Khi chạy Compose thủ
công, đặt cùng biến trong tệp `.env` cạnh `compose.yaml` hoặc export trong shell
trước khi chạy `docker compose up -d --build --wait`. Google Identity Services
chỉ cần Client ID cho quy trình này.

API xác minh thông tin đăng nhập từ Google và lưu playlist của từng tài khoản
trong SQLite, trên volume Docker `account_data`. Sao lưu volume này cùng cơ sở
dữ liệu nếu cần chuyển máy chủ. Lệnh `docker compose down -v` sẽ xóa volume
và dữ liệu đã lưu.

GPS trực tiếp được xử lý trong trình duyệt. Tọa độ làm tròn đến hai chữ số thập
phân được gửi tới Open-Meteo và BigDataCloud để tra thời tiết và khu vực.

## Chế độ hiển thị

Cả hai chế độ có bảng GPS, thời tiết, YouTube và playlist. **Điện thoại**
xếp các thẻ GPS theo chiều dọc. **Màn hình xe** dùng chữ số tốc độ lớn và
xếp các thẻ cạnh nhau trên màn hình rộng. Chế độ hiển thị được ghi nhớ theo
trình duyệt.

**Điện thoại** dùng GPS của điện thoại khi mở trang ở đó và hiển thị trực tiếp
tốc độ báo về từ trình duyệt. **Màn hình xe** dùng GPS trực tiếp của trình duyệt
trên xe. Chế độ xe lọc nhẹ các dao động nhỏ giữa các mẫu; tốc độ về 0, khởi hành
và thay đổi lớn được hiển thị ngay. Cả hai chế độ có thể ước tính tốc độ từ
tọa độ GPS đủ chính xác nếu trình duyệt không cung cấp giá trị đo. Trình duyệt
phải hỗ trợ Geolocation và được cấp quyền Vị trí.

Lần đầu đăng nhập bằng Google sẽ tạo tài khoản ứng dụng. Tab **YouTube & playlist**
dùng tài khoản này để truy cập danh sách lưu trên server. Liên kết **Mở YouTube**
dùng phiên YouTube đang có trên thiết bị.

Khi quay về tab **Bảng GPS**, khung phát vẫn hiển thị và giữ nguyên phiên phát.
Trang gửi lệnh tạm dừng khi trình duyệt báo rằng trang bị ẩn hoặc rời đi. Việc tạm
dừng khi có cuộc gọi còn phụ thuộc hệ điều hành và trình duyệt của thiết bị.

## Dữ liệu đường bộ và tìm kiếm YouTube

Giới hạn tốc độ và điểm giao thông lấy từ OpenStreetMap qua Overpass. Vòng
biển báo chỉ hiện số khi định vị đủ chính xác và các đoạn đường gần đó không
cho kết quả mâu thuẫn. Biển báo trên đường là nguồn để người lái đối chiếu.
Biểu tượng kèm khoảng cách thể hiện điểm gần vị trí, kể cả điểm trên đường bên cạnh.

Để mở tìm kiếm trong web, bật **YouTube Data API v3** trong Google Cloud, tạo
khóa chỉ dành cho API này và lưu vào GitHub Actions **Secrets** với tên
`YOUTUBE_API_KEY`. Khi chạy Compose thủ công, đặt khóa trong môi trường của
server. Playlist đã lưu ở bản cũ được chuyển sang **Yêu thích** khi nâng cấp.

Nút **Phát khi xem GPS** giữ một khung YouTube nhỏ trên bảng GPS. Khi rời
trang hoặc khóa màn hình, YouTube và hệ điều hành quyết định phiên phát,
và trang yêu cầu tạm dừng khi nhận được sự kiện ẩn trang.
