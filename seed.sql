-- Sample data. Dates are relative to today so the demo always has upcoming events.
INSERT INTO VENUE (VENUE_NAME, CAPACITY) VALUES
 ('Grand Ballroom', 200),
 ('Lakeview Hall', 80),
 ('Tech Hub Auditorium', 10),
 ('Garden Pavilion', 150);

INSERT INTO VENDOR (VENDOR_NAME, AVAILABILITY) VALUES
 ('Royal Catering', 'AVAILABLE'),
 ('SoundWave Audio', 'AVAILABLE'),
 ('Bloom Decorators', 'AVAILABLE'),
 ('SnapStudio Photography', 'AVAILABLE'),
 ('Swift Transport', 'UNAVAILABLE');

INSERT INTO EVENT (EVENT_NAME, EVENT_DATE, VENUE_ID) VALUES
 ('Annual Tech Summit',     DATE_ADD(CURDATE(), INTERVAL 10 DAY), 1),
 ('Wedding Expo',           DATE_ADD(CURDATE(), INTERVAL 20 DAY), 4),
 ('Startup Pitch Night',    DATE_ADD(CURDATE(), INTERVAL 5 DAY),  3),
 ('Cultural Evening',       DATE_ADD(CURDATE(), INTERVAL 30 DAY), 2),
 ('Alumni Meetup',          DATE_ADD(CURDATE(), INTERVAL 45 DAY), 1),
 ('Last Month Workshop',    DATE_SUB(CURDATE(), INTERVAL 20 DAY), 2);

INSERT INTO SCHEDULE (EVENT_ID, START_DATE, END_DATE)
SELECT EVENT_ID, EVENT_DATE, EVENT_DATE FROM EVENT WHERE EVENT_ID <> 2;
INSERT INTO SCHEDULE (EVENT_ID, START_DATE, END_DATE)
SELECT EVENT_ID, EVENT_DATE, DATE_ADD(EVENT_DATE, INTERVAL 2 DAY) FROM EVENT WHERE EVENT_ID = 2;

INSERT INTO BUDGET (TOTAL_BUDGET, EVENT_ID) VALUES
 (500000, 1), (350000, 2), (60000, 3), (120000, 4), (200000, 5), (45000, 6);

INSERT INTO TASK (TASK_NAME, EVENT_ID) VALUES
 ('Book keynote speakers', 1), ('Print badges', 1), ('Set up registration desk', 1),
 ('Confirm exhibitors', 2), ('Arrange stage lighting', 2),
 ('Invite investors', 3), ('Prepare pitch timer', 3),
 ('Rehearsal schedule', 4), ('Send alumni invitations', 5), ('Collect feedback forms', 6);

INSERT INTO EVENT_VENDOR (EVENT_ID, VENDOR_ID) VALUES
 (1, 1), (1, 2), (2, 3), (2, 4), (3, 2), (4, 3), (5, 1);

INSERT INTO ATTENDEE (ATTENDEE_NAME, PHONE_NUMBER, EVENT_ID) VALUES
 ('Rahim Uddin',   '+8801711000001', 1),
 ('Nusrat Jahan',  '+8801711000002', 1),
 ('Tanvir Hasan',  '+8801711000003', 1),
 ('Sadia Islam',   '+8801711000004', 2),
 ('Imran Khan',    '+8801711000005', 2),
 ('Farhana Akter', '+8801711000006', 3),
 ('Mahmud Hasan',  '+8801711000007', 3),
 ('Ayesha Siddika','+8801711000008', 3),
 ('Kamal Hossain', '+8801711000009', 3),
 ('Rafiq Ahmed',   '+8801711000010', 3),
 ('Lamia Rahman',  '+8801711000011', 3),
 ('Nabil Chowdhury','+8801711000012', 4),
 ('Mitu Sultana',  '+8801711000013', 6);
