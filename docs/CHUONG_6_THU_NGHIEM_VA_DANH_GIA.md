# CHƯƠNG 6. THỬ NGHIỆM VÀ ĐÁNH GIÁ

Chương này trình bày các thử nghiệm đã thực hiện trên RecoPilot và đánh giá kết quả theo hai nhóm: (1) kiểm tra luồng chức năng, an toàn dữ liệu và chất lượng gợi ý ngoại tuyến; (2) đo hiệu năng API khi tăng số lượng bản sao ứng dụng. Các kết quả được lấy từ test tự động, chạy trình duyệt với Netlify CLI ở chế độ offline và các lần chạy tải trên Docker cục bộ.

Các số liệu trong chương mô tả môi trường thử nghiệm, không phải cam kết SLA. Hệ thống chưa được triển khai lên Netlify có liên kết dự án để kiểm tra runtime hoặc giới hạn của dịch vụ được quản lý.

## 6.1. Các kịch bản thử nghiệm

### 6.1.1. Kịch bản 1: Kiểm tra chức năng và chất lượng gợi ý

**Mục tiêu.** Xác minh các luồng chính của hệ thống hoạt động đúng với các vai trò merchant và customer; dữ liệu được giới hạn theo tenant; việc ghi nhận sự kiện tuân thủ consent; kết quả gợi ý có thể được dùng cho analytics và A/B testing. Kịch bản cũng đánh giá ngoại tuyến thuật toán gợi ý trên tập dữ liệu lịch sử.

**Môi trường.** API được kiểm tra bằng Node.js; một phần luồng giao diện chạy qua Netlify CLI 27.23.0 ở chế độ offline với Node.js 22.23.5. PostgreSQL 16.16 và Redis 7 được chạy trong Docker; Redis REST được cung cấp qua proxy cục bộ. Đây là kiểm tra tích hợp cục bộ, không phải kiểm tra website đã triển khai.

**Quy trình kiểm thử chức năng.**

1. Merchant đăng nhập, tạo/chọn cửa hàng, cấu hình danh mục sản phẩm, widget và API key.
2. Gửi yêu cầu gợi ý và xác minh các bộ lọc đối với sản phẩm bị ẩn, hết hàng, sai danh mục hoặc trùng với sản phẩm hiện tại. Gửi lại yêu cầu để kiểm tra cache và phân nhóm thí nghiệm ổn định.
3. Customer thực hiện consent trước khi phát sinh sự kiện; kiểm tra impression, click và purchase attribution, sau đó đối chiếu analytics và kết quả thí nghiệm.
4. Thử truy cập chéo tenant, dùng sai phạm vi API key, giả mạo consent và yêu cầu xóa dữ liệu customer. Kiểm tra phản hồi từ API và trạng thái dữ liệu sau thao tác.
5. Trên Netlify CLI cục bộ, xác minh dashboard, trang analytics, trang experiment, recommendation function, cache hit lần gọi thứ hai, consent và cơ chế chặn demo checkout ngoài môi trường local.

**Kết quả chức năng.** Lần chạy Node test gần nhất ghi nhận 31/31 test thành công. Bộ test Python ghi nhận 23/23 test thành công. Kiểm thử trình duyệt độc lập đạt 20/20 tiêu chí trong các luồng được chọn; kiểm thử Netlify CLI đạt 9/9 tiêu chí. Không có lỗi trang hoặc yêu cầu mạng ngoài dự kiến trong lần chạy Netlify; mã 404 của checkout là phản hồi bảo vệ có chủ đích. Các truy cập chéo tenant và việc ghi consent trái quyền bị từ chối. Recommendation trả HTTP 200, lọc catalog đúng trong các trường hợp đã kiểm tra, và lần gọi lặp lại ghi nhận cache hit. Kết quả và trace được lưu trong [acceptance report](../reports/independent_acceptance/ACCEPTANCE_REPORT.md), [kết quả Netlify local](../reports/independent_acceptance/netlify_local_results.json) và [browser trace](../reports/independent_acceptance/netlify_local_trace.zip).

**Quy trình đánh giá mô hình ngoại tuyến.** Pipeline sử dụng bộ UCI Online Retail. Từ 541.909 dòng ban đầu, sau làm sạch còn 389.567 dòng. Dữ liệu được chia theo thời gian; các ranh giới đơn hàng và timestamp được giữ nguyên khi tạo các phần development, validation và test. Việc lựa chọn mô hình được thực hiện trên development/validation, không lựa chọn theo điểm của test.

| Chỉ số của mô hình `repeat` trên giai đoạn test đã dành riêng | Giá trị |
|---|---:|
| Số dòng sạch trong giai đoạn test | 58.454 |
| Số đơn hàng / khách hàng | 2.501 / 1.553 |
| NDCG@10 | 0,2576 |
| Precision@10 | 0,1984 |
| Recall@10 | 0,1726 |
| Hit@10 | 0,7133 |
| Catalog coverage@10 | 0,4259 |
| Chênh lệch NDCG@10 so với baseline `repeat` | 0,0000 |

Mô hình `repeat` đạt NDCG@10 bằng baseline `repeat`; khoảng tin cậy bootstrap 95% của chênh lệch là [0; 0]. Không có ứng viên nào vượt baseline trong bước lựa chọn, vì vậy không đăng ký hay phát hành mô hình mới; artifact đang hoạt động được giữ nguyên. Giai đoạn test này đã được sử dụng nên kết quả không được xem là xác nhận độc lập mới. Báo cáo chi tiết nằm trong [ML report](../reports/ML_REPORT.md).

### 6.1.2. Kịch bản 2: Kiểm thử tải và mở rộng ngang

**Mục tiêu.** Kiểm tra khả năng chạy đồng thời từ 3 đến 8 API replica trên laptop, theo dõi độ trễ và tỷ lệ phản hồi HTTP thành công khi tải tăng. Để so sánh tác động của số replica, tổng ngân sách PostgreSQL pool và giới hạn xử lý recommendation được giữ ở 50; tổng hàng đợi admission giữ ở 5.000. Các replica dùng chung PostgreSQL và Redis REST.

**Quy trình.** Với từng cấu hình 3, 4, 5, 6, 7 và 8 replica, bộ kiểm thử thực hiện lần lượt:

- Gửi burst 100, 1.000 và 5.000 yêu cầu recommendation đồng thời.
- Gửi 601 yêu cầu dùng chung rate-limit key qua nhiều replica; kỳ vọng 600 yêu cầu được phép và yêu cầu cuối nhận HTTP 429.
- Tăng tải từ 100 lên 500 yêu cầu/giây trong 20 giây, tổng cộng 6.000 yêu cầu.
- Duy trì 500 yêu cầu/giây trong 60 giây, tổng cộng 30.000 yêu cầu.

Mỗi cấu hình dùng một database benchmark riêng và database được xóa sau khi chạy. Load generator nằm trên cùng Docker network với API để giảm ảnh hưởng của port forwarding trên Windows. Docker stats được lấy mẫu xấp xỉ mỗi giây.

## 6.2. Đánh giá

### 6.2.1. Đánh giá chức năng và mô hình

Kết quả test và browser test cho thấy các luồng merchant/customer, xác thực và phân quyền, lọc gợi ý, cache, consent, attribution, analytics, experiment và xóa dữ liệu hoạt động đúng trong các trường hợp đã kiểm tra. Các bài kiểm tra tenant/API key đã xác nhận hệ thống từ chối những yêu cầu chéo phạm vi. Đây là kết quả kiểm thử trên các đường đi cụ thể, không phải kiểm thử xâm nhập độc lập.

Kết quả offline cho thấy mô hình lặp lại sản phẩm mua trước (`repeat`) là baseline phù hợp nhất trong các ứng viên được đánh giá, nhưng không cho thấy cải thiện so với chính baseline. Khoảng cách giữa nhóm khách hàng có lịch sử và nhóm lạnh cũng đáng chú ý: NDCG@10 lần lượt là 0,2766 và 0,1136 trong phân tích phân đoạn; recall đối với sản phẩm mới là 0,0081, trong khi recall sản phẩm lặp lại là 0,5249. Các số liệu phân đoạn là chẩn đoán trên cùng giai đoạn test đã sử dụng, không phải phép xác nhận mới.

Do dữ liệu UCI chủ yếu phản ánh giao dịch mua lịch sử, kết quả này không đo CTR, chất lượng gợi ý theo view/cart/search hoặc tác động kinh doanh trực tuyến. Tồn kho theo thời điểm cũng không được quan sát độc lập trong bộ dữ liệu. Vì vậy, không thể suy ra mức tăng doanh thu hay hiệu quả của recommendation trên storefront thực từ các chỉ số ngoại tuyến trên.

### 6.2.2. Đánh giá hiệu năng và khả năng mở rộng

Bảng dưới đây ghi p95 của API recommendation trong burst, throughput tại mức 5.000 yêu cầu và kết quả soak. Mỗi cấu hình chỉ chạy một lần; kết quả phù hợp để so sánh trong môi trường này nhưng không đại diện cho khoảng tin cậy.

| Số replica | Pool mỗi replica | p95 tại 100 đồng thời | p95 tại 1.000 đồng thời | p95 tại 5.000 đồng thời | Throughput tại 5.000 | HTTP 200 tại 5.000 | Soak 500 req/s trong 60 giây |
|---:|---|---:|---:|---:|---:|---:|---|
| 3 | 17/17/16 | 369,62 ms | 1.320,18 ms | 4.064,49 ms | 1.070,69 req/s | 5.000/5.000 | 30.000/30.000; p95 7,35 ms |
| 4 | 13/13/12/12 | 235,59 ms | 858,32 ms | 2.961,30 ms | 1.439,21 req/s | 5.000/5.000 | 30.000/30.000; p95 6,22 ms |
| 5 | 10 mỗi replica | 172,36 ms | 784,36 ms | 3.042,43 ms | 1.399,70 req/s | 5.000/5.000 | 30.000/30.000; p95 9,87 ms |
| 6 | 9/9/8/8/8/8 | 187,91 ms | 787,22 ms | **2.760,60 ms** | **1.528,00 req/s** | 5.000/5.000 | 30.000/30.000; p95 8,91 ms |
| 7 | 8/7/7/7/7/7/7 | 172,10 ms | 782,54 ms | 3.039,17 ms | 1.425,43 req/s | 5.000/5.000 | 30.000/30.000; p95 8,57 ms |
| 8 | 7/7/6/6/6/6/6/6 | **158,34 ms** | **762,07 ms** | 2.844,25 ms | 1.491,75 req/s | 5.000/5.000 | 30.000/30.000; p95 8,87 ms |

Tất cả cấu hình đều trả 100% HTTP 200 ở các burst 100, 1.000 và 5.000; không có lỗi truyền tải. Cả sáu cấu hình hoàn tất ramp với 6.000/6.000 HTTP 200. Soak hoàn tất 30.000/30.000 yêu cầu ở xấp xỉ 499,9 req/s. Bài kiểm tra rate limit liên replica đều trả 600 HTTP 200 và một HTTP 429 như dự kiến, cho thấy counter được chia sẻ giữa các replica trong cấu hình Docker này.

Theo mục tiêu thiết kế p95 dưới 500 ms, các cấu hình đáp ứng mục tiêu ở mức 100 yêu cầu đồng thời trong lần chạy này, nhưng không đạt ở mức 1.000 hoặc 5.000. Cấu hình 6 replica có p95 và throughput tốt nhất ở mức 5.000 trong sáu phép đo đơn; cấu hình 8 replica có p95 tốt nhất ở mức 100 và 1.000. Kết quả không tăng đều theo số replica, do tổng pool cơ sở dữ liệu vẫn được cố định ở 50 và các dịch vụ dùng chung không được nhân bản cùng API.

### 6.2.3. Tài nguyên và giới hạn

Laptop thử nghiệm có 20 logical CPU và khoảng 16,1 GiB RAM hiển thị; Docker được cấp khoảng 11,68 GiB. Khi chạy 8 replica, tổng bộ nhớ API cao nhất được lấy mẫu khoảng 664 MiB. Redis REST proxy đạt đỉnh mẫu khoảng 406,78% CPU và PostgreSQL khoảng 218,41%; Redis server chỉ đạt khoảng 20,49% trong cùng cấu hình. CPU của Docker có thể vượt 100% vì phần trăm được tính trên nhiều lõi. Mẫu CPU không đều giữa các lần chạy và có thể bỏ lỡ đỉnh ngắn; do đó nên xem đây là dấu hiệu tài nguyên cần phân tích thêm, không phải phép đo so sánh tuyệt đối. Mức sử dụng CPU cao hơn ở proxy Redis REST so với Redis server gợi ý overhead ở lớp REST có thể giới hạn hiệu quả của việc thêm API replica.

Các kết quả xác nhận 3–8 replica có thể khởi động và xử lý workload đã định nghĩa trên laptop. Chúng chưa xác định ngưỡng tải tối đa vì tốc độ soak chỉ được đặt ở 500 req/s, không tăng dần tới khi hệ thống lỗi. Ngoài ra, test chạy bằng Docker cục bộ chứ không phải Netlify hosted functions; cấu hình concurrency, giới hạn vùng triển khai và đặc tính dịch vụ managed chưa được đo.

Tổng hợp theo tiêu chí nghiệm thu: luồng chức năng và các workflow cục bộ đã kiểm tra đạt; mô hình không chứng minh cải thiện so với baseline; cấu hình 3–8 replica đạt mục tiêu tỷ lệ HTTP 200 và soak ở mức tải đã chọn; mục tiêu p95 dưới 500 ms không đạt từ 1.000 request đồng thời trở lên; năng lực tối đa và hiệu năng trên Netlify vẫn chưa được xác nhận. Artifact tải chi tiết có trong [báo cáo 3–8 replica](../reports/independent_acceptance/LOCAL_3_TO_8_API_REPLICA_CAPACITY.md) và các file JSON kèm theo.
