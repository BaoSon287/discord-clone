FROM postgres@sha256:b0f9560a2de083e2cc7382e75f808c7381a32852a7ec49117deedb300e552b24
RUN apk add --no-cache iproute2-tc=7.0.0-r0 python3=3.14.11-r0
COPY gateway.py /gateway.py
ENTRYPOINT ["python3","-u","/gateway.py"]
