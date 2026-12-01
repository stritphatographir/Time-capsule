# syntax=docker/dockerfile:1
FROM python:3.13-slim AS frontend
WORKDIR /source
COPY . .
# Collect optional asset directories without requiring empty placeholders.
RUN mkdir /frontend && cp ./*.html /frontend/ && cp capsules.json /frontend/ && \
    for dir in css js img assets fonts presentation; do \
      if [ -d "$dir" ]; then cp -R "$dir" /frontend/; fi; \
    done

FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MEDIA_DIR=/data/media
WORKDIR /srv/timecapsule
COPY ["Time-capsule backend/requirements.txt", "/tmp/requirements.txt"]
RUN pip install --no-cache-dir -r /tmp/requirements.txt && \
    groupadd --gid 10001 capsule && useradd --uid 10001 --gid capsule --create-home capsule && \
    mkdir -p /data/media && chown capsule:capsule /data/media
COPY ["Time-capsule backend/", "Time-capsule backend/"]
COPY --from=frontend /frontend/ ./
COPY deploy/entrypoint.sh /usr/local/bin/timecapsule-entrypoint
RUN sed -i 's/\r$//' /usr/local/bin/timecapsule-entrypoint && chmod 755 /usr/local/bin/timecapsule-entrypoint
USER capsule
EXPOSE 8000
ENTRYPOINT ["/usr/local/bin/timecapsule-entrypoint"]
