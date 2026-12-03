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

Bảng GPS có widget ảnh bìa, tên bài và điều khiển. Khung YouTube nhúng tạm
dừng khi được ẩn và có thể phát tiếp trong tab YouTube. Liên kết **Mở trong
YouTube** chuyển sang ứng dụng hoặc trang YouTube của thiết bị. Khi trình duyệt
báo trang bị ẩn, web cũng yêu cầu tạm dừng. Việc nhận biết cuộc gọi phụ thuộc
hệ điều hành và trình duyệt.

## Dữ liệu đường bộ và tìm kiếm YouTube

Giới hạn tốc độ, hình học đường và điểm cảnh báo lấy từ OpenStreetMap qua
Overpass. Server lưu bản đồ quanh các ô tọa độ làm tròn và làm mới bản lưu sau
hai phút khi có yêu cầu. Trên bảng GPS, bấm biểu tượng bản đồ để xem sơ đồ đường,
tên đường, cảnh báo gần đó và mốc dữ liệu. Biển giới hạn chỉ hiện số khi GPS đủ
chính xác và các đoạn đường gần đó cho kết quả nhất quán. Đối chiếu với biển báo
thực tế. Khoảng cách thể hiện điểm gần vị trí, kể cả điểm trên đường bên cạnh.


Để mở tìm kiếm trong web, bật **YouTube Data API v3** trong Google Cloud, tạo
khóa chỉ dành cho API này và lưu vào GitHub Actions **Secrets** với tên
`YOUTUBE_API_KEY`. Khi chạy Compose thủ công, đặt khóa trong môi trường của
server. Playlist đã lưu ở bản cũ được chuyển sang **Yêu thích** khi nâng cấp.

## Khung hiển thị

Nút mặt trời hoặc mặt trăng trên thanh trên cùng đổi nhanh Ngày/Đêm. Mục
**Cài đặt → Khung hiển thị** lưu riêng Width, Height và lề ngang/dọc
cho Điện thoại và Xe. Width/Height là kích thước thiết kế theo CSS px.
**Đổi dọc/ngang** hoán đổi hai số. Khi cửa sổ nhỏ hơn thiết kế, toàn bộ
khung co đều theo cùng tỷ lệ. Ảnh nền Ngày/Đêm nằm trong khung đang dùng.

Nguồn đường bộ công khai là dữ liệu [OpenStreetMap](https://www.openstreetmap.org/copyright),
bao gồm mạng đường ở Việt Nam. Máy chủ tự nạp lại vùng quanh vị trí GPS khi
bản lưu hết hạn. Trường thiếu dữ liệu hiện **Chưa rõ** hoặc **Chưa ghi nhận**.
Camera là các điểm đã được gắn nhãn trên bản đồ, trong phạm vi 210 m quanh GPS.

Tab **Trạm sạc** lọc các trạm có tên, thương hiệu, đơn vị vận hành hoặc
mạng VinFast / V-GREEN trên OpenStreetMap trong bán kính 15 km, rồi sắp xếp
theo khoảng cách đường chim bay từ GPS. Chọn **Dẫn đường GPS** để xem bản đồ 2D, tuyến ô tô, hướng rẽ kế tiếp,
khoảng cách và thời gian còn lại. Tuyến dùng OSRM, còn nền bản đồ dùng
OpenStreetMap. Nút **GPS** chuyển giữa bám theo xe và xem toàn tuyến, nút **Giọng
nói** dùng giọng tiếng Việt nếu thiết bị hỗ trợ. Khi xe đi chệch tuyến và GPS
đủ chính xác, trang yêu cầu tính lại. Nút **Google Maps** mở chỉ đường tới tọa
độ trạm khi cần dùng ứng dụng bản đồ ngoài. Địa chỉ, giờ mở cửa, số vị trí và thông số chỉ hiện theo
thông tin đã được lập bản đồ. Dữ liệu không cung cấp trạng thái trụ trực tiếp.

Tab **ChatGPT** hỗ trợ gõ câu hỏi hoặc nhấn **Bật mic** và nói “Hi GPT” rồi
nói câu hỏi. Trình duyệt nhận giọng nói, web gửi phần chữ đến API và đọc câu
trả lời trên thiết bị. Mic tắt khi rời tab ChatGPT hoặc khi trang bị ẩn.
Đăng nhập Google để sử dụng. Khi triển khai, đặt `OPENAI_API_KEY` trong
GitHub Actions **Repository secrets** hoặc môi trường Compose chạy thủ công.

Bấm **Âm báo** trên bảng GPS để nghe tiếng Việt khi trình duyệt có giọng phù
hợp. Web đọc giới hạn đã xác định, cảnh báo vượt giới hạn trên bản đồ, một số
điểm giao thông gần theo hướng xe và báo khi mất GPS. Tiếng bíp có thể vẫn hoạt
động nếu trình duyệt cung cấp Web Audio. Âm báo được bật theo phiên và chỉ
phát khi bảng GPS đang hiển thị. Trao đổi giọng nói và dẫn đường trạm sạc có
nút âm thanh riêng.
